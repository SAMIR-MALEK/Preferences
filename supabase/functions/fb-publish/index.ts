import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// النشر في صفحة فيسبوك الرسمية للكلية
// السرّان FB_PAGE_TOKEN و FB_PAGE_ID محفوظان في Supabase ولا يمرّان أبدا بالمتصفح.
// المسموح لهم: المشرف العام، والإدارة (العميد ونائبه)، ورئيسا القسمين.

const GRAPH = 'https://graph.facebook.com/v27.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) throw new Error('غير مصرح')

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(authHeader.replace('Bearer ', ''))
    if (authError || !user) throw new Error('غير مصرح')

    const { data: admin } = await supabaseAdmin
      .from('admins').select('id, role, department, is_active').eq('user_id', user.id).maybeSingle()
    const allowed = !!admin && admin.is_active !== false && (
      admin.role === 'super_admin' || admin.role === 'admin' ||
      (admin.role === 'dept_head' && (admin.department === 'عام' || admin.department === 'خاص'))
    )
    if (!allowed) throw new Error('النشر في صفحة الكلية غير مسموح لهذا الحساب')

    const pageToken = Deno.env.get('FB_PAGE_TOKEN')
    const pageId = Deno.env.get('FB_PAGE_ID')
    if (!pageToken || !pageId) throw new Error('صفحة فيسبوك غير مربوطة: السرّان FB_PAGE_TOKEN و FB_PAGE_ID غير موجودين')

    const body = await req.json()
    const message = String(body?.message ?? '').trim()
    if (!message) throw new Error('نص المنشور فارغ')
    if (message.length > 5000) throw new Error('النص طويل جدا (5000 حرف كحد أقصى)')
    const published = body?.published !== false   // افتراضيا: منشور ظاهر

    // نشر حصة تعويضية: رئيسا القسمين (لقسميهما) والمشرف العام فقط، مرة واحدة لكل حصة
    const makeupId: string | null = body?.makeup_id || null
    if (makeupId) {
      if (admin.role !== 'dept_head' && admin.role !== 'super_admin') throw new Error('نشر الحصص التعويضية من صلاحية رئيسي القسمين')
      const { data: mk } = await supabaseAdmin
        .from('makeup_requests')
        .select('id, status, fb_post_id, assignment:assignments ( level:levels ( department ) )')
        .eq('id', makeupId).maybeSingle()
      if (!mk) throw new Error('الحصة التعويضية غير موجودة')
      if (mk.status !== 'approved') throw new Error('لا تُنشر إلا الحصة المقبولة')
      if (mk.fb_post_id) throw new Error('هذه الحصة منشورة من قبل')
      const ass: any = Array.isArray(mk.assignment) ? mk.assignment[0] : mk.assignment
      const lvl: any = Array.isArray(ass?.level) ? ass.level[0] : ass?.level
      if (admin.role === 'dept_head' && lvl?.department !== admin.department) throw new Error('هذه الحصة ليست من قسمك')
    }

    // نشر حصة عن بعد: نفس القواعد (لا يُنشر رابط الحصة أبدا: النص يُكتب في المنصة)
    const remoteId: string | null = body?.remote_id || null
    if (remoteId) {
      if (admin.role !== 'dept_head' && admin.role !== 'super_admin') throw new Error('نشر الحصص من صلاحية رئيسي القسمين')
      const { data: rs } = await supabaseAdmin
        .from('remote_sessions')
        .select('id, status, link, fb_post_id, assignment:assignments ( level:levels ( department ) )')
        .eq('id', remoteId).maybeSingle()
      if (!rs) throw new Error('الحصة عن بعد غير موجودة')
      if (rs.status !== 'scheduled') throw new Error('هذه الحصة ليست مبرمجة')
      if (rs.fb_post_id) throw new Error('هذه الحصة منشورة من قبل')
      if (rs.link && message.includes(rs.link)) throw new Error('لا يُنشر رابط الحصة في الصفحة العامة')
      const ass: any = Array.isArray(rs.assignment) ? rs.assignment[0] : rs.assignment
      const lvl: any = Array.isArray(ass?.level) ? ass.level[0] : ass?.level
      if (admin.role === 'dept_head' && lvl?.department !== admin.department) throw new Error('هذه الحصة ليست من قسمك')
    }

    const params = new URLSearchParams({ message, published: String(published), access_token: pageToken })
    const res = await fetch(`${GRAPH}/${pageId}/feed`, { method: 'POST', body: params })
    const out = await res.json()
    if (!res.ok || out?.error) {
      // رسالة فيسبوك كما هي، دون أي رمز
      throw new Error('رفض فيسبوك النشر: ' + (out?.error?.message || res.statusText))
    }

    if (makeupId) {
      await supabaseAdmin.from('makeup_requests')
        .update({ fb_post_id: out.id, fb_published_at: new Date().toISOString(), fb_published_by: admin.id })
        .eq('id', makeupId)
    }

    if (remoteId) {
      await supabaseAdmin.from('remote_sessions')
        .update({ fb_post_id: out.id, fb_published_at: new Date().toISOString(), fb_published_by: admin.id })
        .eq('id', remoteId)
    }

    return json({ success: true, id: out.id, published, by: admin.role })
  } catch (error: any) {
    return json({ error: error.message }, 400)
  }
})
