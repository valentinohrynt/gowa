import { useState, type FormEvent } from 'react'
import {
  endpoints,
  assemblePath,
  requiresConfirmation,
  resolveSchema,
  type Endpoint,
  type Schema,
} from '@/api/openapi'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAppInfo } from '@/hooks/use-app-info'
import { toApiError } from '@/lib/api-error'
import { http } from '@/lib/http'
import { useConnection } from '@/stores/connection'
import { useDeviceStore } from '@/stores/device'

const selectStyle = 'border-input bg-background min-h-9 w-full rounded-md border px-3 text-sm'
const endpointId = (endpoint: Endpoint) => `${endpoint.method.toUpperCase()} ${endpoint.path}`
const isChatwoot = (endpoint: Endpoint) => endpoint.path.includes('/chatwoot/')

export default function ApiExplorerPage() {
  const [search, setSearch] = useState('')
  const [selection, setSelection] = useState('')
  const connection = useConnection((state) => state.connectionId)
  const selectedDevice = useDeviceStore((state) => state.selectedDeviceId)
  const { data: info } = useAppInfo()
  const available = endpoints.filter((endpoint) => !isChatwoot(endpoint) || info?.chatwoot_enabled)
  const matches = available.filter((endpoint) =>
    `${endpointId(endpoint)} ${endpoint.summary ?? ''} ${endpoint.tags?.join(' ') ?? ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  const selected = matches.find((endpoint) => endpointId(endpoint) === selection)

  return (
    <>
      <PageHeader
        title="API Explorer"
        description="Run a documented GOWA operation with the current connection and selected device."
      />
      <div className="gowa-api-workspace">
        <Card className="gowa-api-directory">
          <CardHeader><CardTitle>Operations</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Label htmlFor="api-search">Search by feature, method or route</Label>
            <Input id="api-search" placeholder="Chat, call logs, blocklist…" value={search} onChange={event => setSearch(event.currentTarget.value)} />
            <p className="text-muted-foreground text-xs">{matches.length} matching operations</p>
            <div className="gowa-operation-list" aria-label="API operations">
              {matches.map(endpoint => <button type="button" key={endpointId(endpoint)} aria-pressed={endpointId(endpoint) === selection} onClick={() => setSelection(endpointId(endpoint))}>
                <span className="gowa-http-method" data-method={endpoint.method.toLowerCase()}>{endpoint.method.toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{endpoint.summary || endpoint.path}</span><code className="text-muted-foreground block truncate text-[10px]">{endpoint.path}</code></span>
              </button>)}
            </div>
          </CardContent>
        </Card>
        {selected ? <OperationForm key={`${connection}:${selectedDevice}:${selection}`} endpoint={selected} serverBasePath={info?.base_path ?? ''} /> :
          <div className="gowa-api-empty"><span>API workspace</span><p>Choose an operation to configure its parameters, execute it, and inspect the response.</p></div>}
      </div>
    </>
  )
}

function exampleValue(raw: Schema, depth = 0): unknown {
  const schema = resolveSchema(raw)
  if (schema.example !== undefined) return schema.example
  if (schema.default !== undefined) return schema.default
  if (schema.enum?.length) return schema.enum[0]
  if (depth >= 4) return null
  if (schema.properties) {
    return Object.fromEntries(
      (schema.required ?? []).flatMap((key) => {
        const field = schema.properties?.[key]
        return field ? [[key, exampleValue(field, depth + 1)]] : []
      }),
    )
  }
  if (schema.type === 'array') return schema.items ? [exampleValue(schema.items, depth + 1)] : []
  if (schema.type === 'integer' || schema.type === 'number') return 0
  if (schema.type === 'boolean') return false
  return ''
}

function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function OperationForm({
  endpoint,
  serverBasePath,
}: {
  endpoint: Endpoint
  serverBasePath: string
}) {
  const content = endpoint.requestBody?.content ?? {}
  const contentTypes = Object.keys(content)
  const [mediaType, setMediaType] = useState(contentTypes[0] ?? '')
  const [parameters, setParameters] = useState<Record<string, string>>({})
  const [form, setForm] = useState<Record<string, string | FileList>>({})
  const [json, setJson] = useState('')
  const [error, setError] = useState('')
  const [response, setResponse] = useState<{
    status: number
    text?: string
    file?: Blob
    filename?: string
  }>()
  const [pending, setPending] = useState(false)
  const schema = resolveSchema(content[mediaType]?.schema)
  const jsonBody = mediaType === 'application/json'
  const safeParameters = endpoint.parameters.filter(
    ({ in: location }) => location === 'path' || location === 'query',
  )
  const pathFields = safeParameters.filter(({ in: location }) => location === 'path')
  const undocumentedPathFields = [...endpoint.path.matchAll(/\{([^{}]+)\}/g)]
    .map(([, name]) => name)
    .filter((name) => !pathFields.some((field) => field.name === name))

  function loadExample() {
    setJson(JSON.stringify(content[mediaType]?.example ?? exampleValue(schema), null, 2))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setResponse(undefined)
    try {
      const path = assemblePath(
        endpoint.path,
        Object.fromEntries(
          Object.entries(parameters)
            .filter(([key]) => key.startsWith('path:'))
            .map(([key, value]) => [key.slice(5), value]),
        ),
      )
      const query = new URLSearchParams()
      for (const parameter of safeParameters) {
        const value = parameters[`query:${parameter.name}`]
        if (parameter.in !== 'query' || !value) continue
        const values =
          resolveSchema(parameter.schema).type === 'array'
            ? value.split(',').map((item) => item.trim())
            : [value]
        values.forEach((entry) => query.append(parameter.name, entry))
      }
      let data: unknown
      if (jsonBody && json.trim()) {
        data = JSON.parse(json)
      } else if (mediaType && !jsonBody) {
        const encoded = mediaType === 'multipart/form-data' ? new FormData() : new URLSearchParams()
        for (const [name, value] of Object.entries(form)) {
          if (typeof value !== 'string') {
            if (encoded instanceof FormData)
              Array.from(value).forEach((file) => encoded.append(name, file))
          } else if (value !== '') {
            const array = resolveSchema(schema.properties?.[name]).type === 'array'
            const entries = array ? value.split(',').map((item) => item.trim()) : [value]
            entries.forEach((entry) => encoded.append(name, entry))
          }
        }
        data = encoded
      }
      if (requiresConfirmation(endpoint) && !window.confirm(`Run ${endpointId(endpoint)} on GOWA?`))
        return
      setPending(true)
      const result = await http.request<Blob>({
        method: endpoint.method,
        url: path,
        params: query,
        data,
        responseType: 'blob',
        headers: jsonBody ? { 'Content-Type': 'application/json' } : undefined,
        gowaStripBasePath: path === '/health' ? serverBasePath : undefined,
      })
      const disposition: unknown = result.headers['content-disposition']
      const filename =
        typeof disposition === 'string'
          ? disposition.match(/filename="?([^";]+)"?/i)?.[1]
          : undefined
      const type = result.data.type
      if (
        !filename &&
        (type.includes('json') || type.startsWith('text/') || result.data.size === 0)
      ) {
        const body = await result.data.text()
        const text =
          type.includes('json') && body ? JSON.stringify(JSON.parse(body), null, 2) : body
        setResponse({ status: result.status, text })
      } else {
        setResponse({
          status: result.status,
          file: result.data,
          filename: filename ?? 'gowa-response',
        })
      }
    } catch (cause) {
      const details = toApiError(cause)
      setError([details.status || '', details.message].filter(Boolean).join(' · '))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{endpoint.summary || endpointId(endpoint)}</CardTitle>
        <code className="text-muted-foreground text-xs break-all">{endpointId(endpoint)}</code>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {endpoint.description && (
            <p className="text-muted-foreground text-sm whitespace-pre-line">
              {endpoint.description}
            </p>
          )}
          <fieldset disabled={pending} className="space-y-3">
            {[
              ...safeParameters,
              ...undocumentedPathFields.map((name) => ({
                name,
                in: 'path' as const,
                required: true,
                description: undefined,
                schema: undefined,
              })),
            ].map((parameter) => {
              const key = `${parameter.in}:${parameter.name}`
              const value = parameters[key] ?? ''
              const spec = resolveSchema(parameter.schema)
              return (
                <div className="space-y-1" key={key}>
                  <Label htmlFor={key}>
                    {parameter.name} ({parameter.in}){parameter.required && ' · required'}
                  </Label>
                  {spec.enum || spec.type === 'boolean' ? (
                    <select
                      id={key}
                      className={selectStyle}
                      required={parameter.required}
                      value={value}
                      onChange={(event) =>
                        setParameters({ ...parameters, [key]: event.currentTarget.value })
                      }
                    >
                      <option value="">Choose a value</option>
                      {(spec.enum ?? ['true', 'false']).map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id={key}
                      required={parameter.required}
                      value={value}
                      placeholder={spec.example === undefined ? undefined : String(spec.example)}
                      onChange={(event) =>
                        setParameters({ ...parameters, [key]: event.currentTarget.value })
                      }
                    />
                  )}
                  {parameter.description && (
                    <p className="text-muted-foreground text-xs">{parameter.description}</p>
                  )}
                </div>
              )
            })}
            {contentTypes.length > 1 && (
              <>
                <Label htmlFor="api-content-type">Request format</Label>
                <select
                  id="api-content-type"
                  className={selectStyle}
                  value={mediaType}
                  onChange={(event) => {
                    setMediaType(event.currentTarget.value)
                    setForm({})
                  }}
                >
                  {contentTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </>
            )}
            {jsonBody && (
              <div className="space-y-2">
                <Label htmlFor="api-json">JSON request body</Label>
                <Textarea
                  id="api-json"
                  className="min-h-32 font-mono"
                  required={endpoint.requestBody?.required}
                  value={json}
                  onChange={(event) => setJson(event.currentTarget.value)}
                />
                <Button type="button" variant="outline" size="sm" onClick={loadExample}>
                  Fill example
                </Button>
                {schema.properties && (
                  <details className="text-sm">
                    <summary>Request fields</summary>
                    <dl className="mt-2 space-y-2">
                      {Object.entries(schema.properties).map(([name, field]) => {
                        const spec = resolveSchema(field)
                        return (
                          <div key={name}>
                            <dt className="font-mono text-xs">
                              {name} · {spec.type ?? 'object'}
                              {schema.required?.includes(name) && ' · required'}
                            </dt>
                            <dd className="text-muted-foreground text-xs">{spec.description}</dd>
                          </div>
                        )
                      })}
                    </dl>
                  </details>
                )}
              </div>
            )}
            {mediaType &&
              !jsonBody &&
              Object.entries(schema.properties ?? {}).map(([name, field]) => {
                const spec = resolveSchema(field)
                const id = `api-body-${name}`
                const binary = spec.format === 'binary' || spec.items?.format === 'binary'
                return (
                  <div className="space-y-1" key={name}>
                    <Label htmlFor={id}>
                      {name}
                      {schema.required?.includes(name) && ' · required'}
                    </Label>
                    {binary ? (
                      <Input
                        id={id}
                        type="file"
                        required={schema.required?.includes(name)}
                        multiple={spec.type === 'array'}
                        onChange={(event) => {
                          if (event.currentTarget.files)
                            setForm({ ...form, [name]: event.currentTarget.files })
                        }}
                      />
                    ) : (
                      <Input
                        id={id}
                        required={schema.required?.includes(name)}
                        onChange={(event) =>
                          setForm({ ...form, [name]: event.currentTarget.value })
                        }
                      />
                    )}
                    {spec.description && (
                      <p className="text-muted-foreground text-xs">{spec.description}</p>
                    )}
                  </div>
                )
              })}
          </fieldset>
          <Button type="submit" disabled={pending}>
            {pending ? 'Running…' : 'Run operation'}
          </Button>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          {response && (
            <div className="space-y-2" aria-live="polite">
              <p className="text-sm font-medium">HTTP {response.status}</p>
              {response.file ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (response.file) download(response.file, response.filename ?? 'gowa-response')
                  }}
                >
                  Download response
                </Button>
              ) : (
                <pre className="bg-muted max-h-[30rem] overflow-auto rounded-md p-3 text-xs">
                  {response.text || 'Empty response'}
                </pre>
              )}
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}
