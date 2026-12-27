import { Type, type TProperties } from '@sinclair/typebox'

export function object<T extends TProperties>(properties: T) {
  return Type.Object(properties, { additionalProperties: false })
}

export const empty = object({})
export const id = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })
export const offset = Type.Optional(Type.Integer({ minimum: 0, maximum: 1_000_000 }))
export const level = Type.Optional(Type.Union([
  Type.Literal('standard'), Type.Literal('exhigh'), Type.Literal('lossless'),
  Type.Literal('hires'), Type.Literal('jyeffect'), Type.Literal('jymaster'), Type.Literal('sky'),
]))
