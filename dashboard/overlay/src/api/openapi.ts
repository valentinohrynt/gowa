import definition from 'virtual:gowa-openapi'

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete'
const methods: Method[] = ['get', 'post', 'put', 'patch', 'delete']

export interface Schema {
  $ref?: string
  type?: string
  format?: string
  description?: string
  enum?: string[]
  properties?: Record<string, Schema>
  items?: Schema
  required?: string[]
  example?: unknown
  default?: unknown
}

interface Parameter {
  name: string
  in: 'path' | 'query' | 'header' | 'cookie'
  required?: boolean
  description?: string
  schema?: Schema
}

interface Operation {
  summary?: string
  tags?: string[]
  description?: string
  parameters?: Parameter[]
  requestBody?: {
    required?: boolean
    content: Record<string, { schema?: Schema; example?: unknown }>
  }
}

interface ApiDocument {
  paths: Record<string, Partial<Record<Method, Operation>> & { parameters?: Parameter[] }>
  components?: { schemas?: Record<string, Schema> }
}

export interface Endpoint extends Operation {
  method: Method
  path: string
  parameters: Parameter[]
}

const document = definition as ApiDocument
const callbacks = new Set(['/chatwoot/webhook', '/chatwoot/webhook/{device_id}'])

export const endpoints: Endpoint[] = Object.entries(document.paths).flatMap(([path, item]) => {
  if (callbacks.has(path)) return []
  return methods.flatMap((method) => {
    const operation = item[method]
    if (!operation) return []
    const combined = [...(item.parameters ?? []), ...(operation.parameters ?? [])]
    const params = new Map(combined.map((param) => [`${param.in}:${param.name}`, param]))
    return [{ ...operation, method, path, parameters: [...params.values()] }]
  })
})

export function resolveSchema(schema?: Schema): Schema {
  if (!schema?.$ref) return schema ?? {}
  const name = schema.$ref.split('/').at(-1) ?? ''
  return document.components?.schemas?.[name] ?? {}
}

export function assemblePath(template: string, pathValues: Record<string, string>) {
  return template.replace(/\{([^{}]+)\}/g, (_, key: string) => {
    const value = pathValues[key]
    if (!value?.trim() || value === '.' || value === '..') {
      throw new Error(`Enter a valid ${key}.`)
    }
    return encodeURIComponent(value)
  })
}

export function requiresConfirmation(endpoint: Endpoint) {
  return (
    endpoint.method !== 'get' ||
    ['/app/login', '/app/login-with-code', '/app/logout', '/app/reconnect'].includes(
      endpoint.path,
    ) ||
    endpoint.path.endsWith('/login')
  )
}
