import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '../../../../lib/supabase/server';
import { getSupabaseAdminClient } from '../../../../lib/supabase/admin';

export const runtime = 'nodejs';

export async function GET(request, { params }) {
  const { id } = await params;
  const supabase = await getSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

  const admin = getSupabaseAdminClient();
  const { data: generation, error } = await admin.from('generations')
    .select('id,prompt,duration,aspect_ratio,status,error,created_at,video_path')
    .eq('id', id).eq('user_id', user.id).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not load generation.' }, { status: 500 });
  if (!generation) return NextResponse.json({ error: 'Generation not found.' }, { status: 404 });

  let video_url = null;
  if (generation.status === 'completed' && generation.video_path) {
    const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'generated-videos';
    const { data: signed } = await admin.storage.from(bucket).createSignedUrl(generation.video_path, 3600);
    video_url = signed?.signedUrl || null;
  }
  return NextResponse.json({ generation: { ...generation, video_url } });
}
