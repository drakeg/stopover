import { api } from './api'

export type PhotoRef = { id: string; created_at: string }
export const MAX_PHOTOS = 6
const MAX_BYTES = 350_000 // the server refuses more than 400,000

/** Width and height that fit in a square of `max`, never enlarged. */
export function fitWithin(w: number, h: number, max: number) {
  const k = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/**
 * Redraws a photo as a smaller JPEG, as base64. Redrawing also leaves behind everything that isn't
 * the picture, including the GPS position phones store in photos.
 */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => { throw new Error('This device can’t read that photo. Try a JPEG or PNG.') })
  try {
    for (const [max, quality] of [[1600, 0.8], [1600, 0.65], [1200, 0.65], [900, 0.6], [600, 0.5]]) {
      const { w, h } = fitWithin(bmp.width, bmp.height, max)
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff' // transparent PNGs would turn black
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(bmp, 0, 0, w, h)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_BYTES) return toBase64(blob)
    }
  } finally { bmp.close() }
  throw new Error('That photo is too large.')
}

const toBase64 = (blob: Blob) => new Promise<string>((done, fail) => {
  const r = new FileReader()
  r.onload = () => done(String(r.result).split(',')[1])
  r.onerror = () => fail(new Error('Couldn’t read that photo.'))
  r.readAsDataURL(blob)
})

export async function listPhotos(placeId: string): Promise<PhotoRef[]> {
  const { data, error } = await api.rpc('place_photo_list', { p_place: placeId })
  if (error) throw new Error(error.message)
  return data as PhotoRef[]
}

/** The picture as a data: address. */
export async function loadPhoto(id: string): Promise<string | null> {
  const { data, error } = await api.rpc('place_photo', { p_id: id })
  if (error) throw new Error(error.message)
  return data ? `data:image/jpeg;base64,${data}` : null
}

export async function addPhoto(placeId: string, file: Blob): Promise<void> {
  const { error } = await api.rpc('add_place_photo', { p_place: placeId, p_image: await shrinkPhoto(file) })
  if (error) throw new Error(error.message)
}

export async function deletePhoto(id: string): Promise<void> {
  const { error } = await api.rpc('delete_place_photo', { p_id: id })
  if (error) throw new Error(error.message)
}
