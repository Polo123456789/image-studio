import { createError, defineEventHandler, getRouterParam, readBody, type H3Event } from 'h3'

type Catalog = 'Brand' | 'Style guide' | 'Asset'

function catalogId(event: H3Event, resource: Catalog) {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: `${resource} id is invalid` })
  }
  return id
}

export function catalogCreate<P, R>(create: (payload: P) => R) {
  return defineEventHandler(async event => create(await readBody<P>(event)))
}

export function catalogUpdate<P, R>(resource: Catalog, update: (id: number, payload: P) => R) {
  return defineEventHandler(async event => {
    const id = catalogId(event, resource)
    return update(id, await readBody<P>(event))
  })
}

export function catalogDelete(resource: Catalog, remove: (id: number) => void | Promise<void>) {
  return defineEventHandler(async event => {
    await remove(catalogId(event, resource))
    return { success: true }
  })
}
