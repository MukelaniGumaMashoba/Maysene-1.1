import { createClient } from '@/lib/supabase/client'

const BUCKET = 'files'

/**
 * Uploads a driver document/image to the `files` bucket and returns its
 * public URL. Throws on failure so callers can surface a toast.
 */
export async function uploadDriverFile(
  file: File,
  folder: string
): Promise<string> {
  const supabase = createClient()

  const ext = file.name.split('.').pop() ?? 'bin'
  const fileName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`
  const filePath = `${folder}/${fileName}`

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(filePath, file, { cacheControl: '3600', upsert: false })

  if (uploadError) {
    throw uploadError
  }

  const { data: publicUrlData } = supabase.storage
    .from(BUCKET)
    .getPublicUrl(filePath)

  if (!publicUrlData?.publicUrl) {
    throw new Error('Failed to get public URL')
  }

  return publicUrlData.publicUrl
}
