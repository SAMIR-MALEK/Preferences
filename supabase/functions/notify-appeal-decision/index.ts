import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts'

// بريد إلى الطالب بقرار رئيس القسم في طعنه على الإقصاء: { id } (معرّف الطعن).
// البيانات من exam_appeal_mail بهوية المستدعي (رئيس القسم وحده)، مرة واحدة لكل طعن.
// الإرسال عبر Gmail بنفس السرّين: GMAIL_USER و GMAIL_APP_PASSWORD.

const STUDENT_URL = 'https://preferences-ei8e-one.vercel.app/student'
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function html(d: any) {
  const ok = d.status === 'accepted'
  const verdict = ok
    ? '<p style="margin:0;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:10px 12px;font-weight:bold">قُبل طعنك وأُلغي إقصاؤك من هذا المقياس، ويحق لك اجتياز امتحانه.</p>'
    : '<p style="margin:0;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px 12px;font-weight:bold">رُفض طعنك، ويبقى إقصاؤك من هذا المقياس قائما. هذا القرار نهائي.</p>'
  return `
<div dir="rtl" style="font-family:Arial,Tahoma,sans-serif;max-width:600px;margin:0 auto;color:#1f2937;line-height:1.8;font-size:14px">
  <div style="background:#1a3a6b;padding:18px 22px;border-radius:12px 12px 0 0">
    <p style="color:#c9a227;font-size:12px;margin:0">كلية الحقوق والعلوم السياسية — جامعة محمد البشير الإبراهيمي</p>
    <h1 style="color:#fff;font-size:17px;margin:4px 0 0">قرار الطعن في الإقصاء</h1>
  </div>
  <div style="background:#fff;border:1px solid #e5e7eb;border-top:none;padding:18px 22px;border-radius:0 0 12px 12px">
    <p style="margin:0 0 10px">الطالب(ة) <b>${esc(d.name)}</b> — ${esc(d.level)}</p>
    <p style="margin:0 0 12px">المقياس: <b>${esc(d.module)}</b></p>
    ${verdict}
    ${d.reason ? `<p style="margin:12px 0 0;background:#f9fafb;border-radius:8px;padding:8px 12px">ملاحظة رئيس القسم: ${esc(d.reason)}</p>` : ''}
    <div style="text-align:center;margin:20px 0 4px">
      <a href="${STUDENT_URL}" style="background:#1a3a6b;color:#fff;text-decoration:none;padding:11px 28px;border-radius:9px;font-weight:bold;display:inline-block">فضاء الطالب</a>
    </div>
    <p style="margin:14px 0 0;color:#9ca3af;font-size:12px">رسالة آلية من المنصة البيداغوجية، لا ترد عليها.</p>
  </div>
</div>`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) throw new Error('غير مصرح')
    const { id } = await req.json() as { id: string }
    if (!id) throw new Error('طلب غير صحيح')

    // بهوية المستدعي: الدالة ترفض غير رئيس القسم
    const asUser = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: auth } } })
    const { data: d, error } = await asUser.rpc('exam_appeal_mail', { p_appeal: id })
    if (error) throw new Error(error.message)
    if (!d?.send) return json({ sent: 0 })

    const client = new SMTPClient({ connection: { hostname: 'smtp.gmail.com', port: 465, tls: true,
      auth: { username: Deno.env.get('GMAIL_USER') ?? '', password: Deno.env.get('GMAIL_APP_PASSWORD') ?? '' } } })
    await client.send({
      from: Deno.env.get('GMAIL_USER') ?? '', to: d.email,
      subject: 'Appeal decision - Faculty of Law',
      html: html(d),
    })
    await client.close()

    const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
    await db.from('exclusion_appeals').update({ notified_at: new Date().toISOString() }).eq('id', id)
    return json({ sent: 1 })
  } catch (e: any) {
    return json({ error: e?.message || String(e) }, 400)
  }
})
