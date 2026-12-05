import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts'

// بريد عند كل طلب حصة من أستاذ: إلى رئيس قسم المقياس وإلى نيابة العمادة.
// يستدعيها فضاء الأستاذ بعد نجاح الطلب: { kind: 'makeup' | 'remote', id }.
// تتحقق أن الأستاذ صاحب الطلب هو المستدعي، وأن الطلب ينتظر الموافقة، ولم يُبلَّغ عنه من قبل.
// الإرسال عبر Gmail بالسرّين نفسيهما المستعملين في التذكيرات: GMAIL_USER و GMAIL_APP_PASSWORD.

const PLATFORM_URL = 'https://preferences-ei8e-one.vercel.app/admin'
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const one = (x: any) => (Array.isArray(x) ? x[0] : x)
const pad = (n: any) => (n == null ? '' : String(n).padStart(2, '0'))
const DAYS: Record<string, string> = { sunday: 'الأحد', monday: 'الاثنين', tuesday: 'الثلاثاء', wednesday: 'الأربعاء', thursday: 'الخميس', friday: 'الجمعة', saturday: 'السبت' }

function row(k: string, v: string) {
  return `<tr><td style="padding:6px 10px;color:#6b7280;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 10px;font-weight:bold;color:#111827">${v}</td></tr>`
}

function html(title: string, rows: string) {
  return `
<div dir="rtl" style="font-family:Arial,Tahoma,sans-serif;max-width:600px;margin:0 auto;color:#1f2937;line-height:1.8;font-size:14px">
  <div style="background:#1a3a6b;padding:18px 22px;border-radius:12px 12px 0 0">
    <p style="color:#c9a227;font-size:12px;margin:0">كلية الحقوق والعلوم السياسية — المنصة البيداغوجية</p>
    <h1 style="color:#fff;font-size:17px;margin:4px 0 0">${esc(title)}</h1>
  </div>
  <div style="background:#fff;border:1px solid #e5e7eb;border-top:none;padding:18px 22px;border-radius:0 0 12px 12px">
    <table style="border-collapse:collapse;width:100%">${rows}</table>
    <p style="margin:16px 0 0;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 12px">الطلب ينتظر موافقة رئيس القسم، ولا يراه الطلبة قبلها.</p>
    <div style="text-align:center;margin:20px 0 4px">
      <a href="${PLATFORM_URL}" style="background:#1a3a6b;color:#fff;text-decoration:none;padding:11px 28px;border-radius:9px;font-weight:bold;display:inline-block">فتح المنصة للقبول أو الرفض</a>
    </div>
  </div>
</div>`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
    if (!token) throw new Error('غير مصرح')
    const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
    const { data: { user } } = await db.auth.getUser(token)
    if (!user) throw new Error('غير مصرح')
    const { data: prof } = await db.from('professors').select('id, last_name, first_name').eq('user_id', user.id).maybeSingle()
    if (!prof) throw new Error('غير مصرح')

    const { kind, id } = await req.json() as { kind: 'makeup' | 'remote'; id: string }
    if (!id || (kind !== 'makeup' && kind !== 'remote')) throw new Error('طلب غير صحيح')

    const assSel = 'teaching_type, section_number, group_number, professor_id, module:modules ( name_ar ), level:levels ( name_ar, department )'
    let a: any, title = '', rows = '', table = ''
    const profName = `${prof.last_name} ${prof.first_name}`

    if (kind === 'makeup') {
      table = 'makeup_requests'
      const { data: r } = await db.from(table)
        .select(`id, status, notified_at, requested_date, notes, kind, group_list, assignment:assignments ( ${assSel} ), time_slot:time_slots ( day, start_time, end_time ), room:rooms ( name )`)
        .eq('id', id).maybeSingle()
      if (!r) throw new Error('الطلب غير موجود')
      a = one(r.assignment)
      if (a?.professor_id !== prof.id) throw new Error('غير مصرح')
      if (r.status !== 'pending' || r.notified_at) return json({ skipped: true })
      const ts = one(r.time_slot), room = one(r.room)
      const kindLabel = r.kind === 'تجمع' ? 'تجمع' : r.kind === 'إضافية' ? 'حصة إضافية' : 'حصة تعويضية'
      title = `طلب ${kindLabel} — ${profName}`
      const groups = r.kind === 'تجمع' && Array.isArray(r.group_list)
        ? r.group_list.map((g: any) => g.group != null ? `الفوج ${pad(g.group)}` : `المجموعة ${pad(g.section)}`).join('، ') : ''
      rows = row('الأستاذ', esc(profName)) + row('النوع', esc(kindLabel))
        + row('المقياس', esc(one(a.module)?.name_ar)) + row('المستوى', esc(one(a.level)?.name_ar))
        + row(a.teaching_type === 'محاضرة' ? 'المجموعة' : 'الفوج', esc(groups || (a.teaching_type === 'محاضرة' ? pad(a.section_number) : pad(a.group_number))))
        + row('التاريخ', esc(`${DAYS[String(ts?.day || '').toLowerCase()] || ts?.day || ''} ${String(r.requested_date).split('-').reverse().join('/')}`))
        + row('الساعة', esc(`${String(ts?.start_time || '').slice(0, 5)} – ${String(ts?.end_time || '').slice(0, 5)}`))
        + row('القاعة', esc(room?.name)) + (r.notes ? row('ملاحظة الأستاذ', esc(r.notes)) : '')
    } else {
      table = 'remote_sessions'
      const { data: r } = await db.from(table)
        .select(`id, status, notified_at, starts_at, link, assignment:assignments ( ${assSel} )`).eq('id', id).maybeSingle()
      if (!r) throw new Error('الطلب غير موجود')
      a = one(r.assignment)
      if (a?.professor_id !== prof.id) throw new Error('غير مصرح')
      if (r.status !== 'pending' || r.notified_at) return json({ skipped: true })
      title = `طلب حصة عن بعد — ${profName}`
      const when = new Date(r.starts_at).toLocaleString('ar-DZ', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Algiers' })
      rows = row('الأستاذ', esc(profName)) + row('النوع', 'حصة عن بعد')
        + row('المقياس', esc(one(a.module)?.name_ar)) + row('المستوى', esc(one(a.level)?.name_ar))
        + row(a.teaching_type === 'محاضرة' ? 'المجموعة' : 'الفوج', esc(a.teaching_type === 'محاضرة' ? pad(a.section_number) : pad(a.group_number)))
        + row('الموعد', esc(when))
        + row('الرابط', `<a href="${esc(r.link)}" dir="ltr" style="color:#1d4ed8">${esc(r.link)}</a>`)
    }

    const dept = one(a.level)?.department
    const { data: emails } = await db.from('notify_emails').select('key, email').in('key', [dept, 'vdp'])
    const to = [...new Set((emails || []).map((e: any) => e.email).filter(Boolean))]
    if (!to.length) return json({ skipped: true, reason: 'no recipients' })

    const client = new SMTPClient({ connection: { hostname: 'smtp.gmail.com', port: 465, tls: true,
      auth: { username: Deno.env.get('GMAIL_USER') ?? '', password: Deno.env.get('GMAIL_APP_PASSWORD') ?? '' } } })
    await client.send({
      from: Deno.env.get('GMAIL_USER') ?? '', to,
      subject: kind === 'remote' ? 'New online session request - Faculty of Law' : 'New session request - Faculty of Law',
      html: html(title, rows),
    })
    await client.close()
    await db.from(table).update({ notified_at: new Date().toISOString() }).eq('id', id)
    return json({ sent: to.length })
  } catch (e: any) {
    return json({ error: e.message }, 400)
  }
})
