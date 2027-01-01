import { serviceCall } from './artwork-service'
import type { Render } from './renders'

/** The studio's side of the render service's /renders endpoints. Server only. */
export const renderService = {
  async list(customer: string) {
    const reply = await serviceCall(`/renders/${customer}`, 'GET')
    return ((await reply.json()) as { renders: Omit<Render, 'room'>[] }).renders
  },
  async fileUrl(customer: string, id: string, file: string, saveAs?: string | null) {
    const query = saveAs ? `?${new URLSearchParams({ save_as: saveAs })}` : ''
    const reply = await serviceCall(`/renders/${customer}/${id}/${file}${query}`, 'GET')
    return reply.headers.get('location')
  },
  async saveThumb(customer: string, id: string, jpeg: string) {
    await serviceCall(`/renders/${customer}/${id}/thumb`, 'POST', { jpeg })
  },
  async remove(customer: string, id: string) {
    await serviceCall(`/renders/${customer}/${id}`, 'DELETE')
  },
}
