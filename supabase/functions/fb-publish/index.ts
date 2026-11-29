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
      .from('admins').select('role, department, is_active').eq('user_id', user.id).maybeSingle()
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

    const params = new URLSearchParams({ message, published: String(published), access_token: pageToken })
    const res = await fetch(`${GRAPH}/${pageId}/feed`, { method: 'POST', body: params })
    const out = await res.json()
    if (!res.ok || out?.error) {
      // رسالة فيسبوك كما هي، دون أي رمز
      throw new Error('رفض فيسبوك النشر: ' + (out?.error?.message || res.statusText))
    }

    return json({ success: true, id: out.id, published, by: admin.role })
  } catch (error: any) {
    return json({ error: error.message }, 400)
  }
})
