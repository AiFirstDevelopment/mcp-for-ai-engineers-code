// OpenTelemetry. The SDK records a span for every MCP request it serves (method, tool name, protocol
// version, outcome) and a duration metric, through the global OpenTelemetry API, once the server is
// made with openTelemetry: true and an OpenTelemetry SDK is registered. This file registers one:
//
//   OTEL=stderr                          each finished span as a JSON line on stderr
//   OTEL_EXPORTER_OTLP_ENDPOINT=<url>    spans sent over OTLP/HTTP to a collector (Jaeger, Grafana, ...)
//
// With neither, nothing is registered and the SDK's instrumentation records nothing.
// The W3C trace-context propagator lets a client's trace continue into the server: the client puts
// traceparent in the request's _meta, and the server's span becomes its child.
import { propagation, trace } from '@opentelemetry/api'
import { ExportResultCode, W3CTraceContextPropagator, type ExportResult } from '@opentelemetry/core'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { SimpleSpanProcessor, TracerProvider, type ReadableSpan, type SpanExporter } from '@opentelemetry/sdk-trace'

// Finished spans as JSON lines on stderr (never stdout, which is the protocol on stdio).
export class StderrSpanExporter implements SpanExporter {
  export(spans: ReadableSpan[], done: (result: ExportResult) => void) {
    for (const s of spans) {
      const ms = s.duration[0] * 1000 + s.duration[1] / 1e6
      console.error(JSON.stringify({
        t: new Date().toISOString(), level: 'info', event: 'span', msg: s.name,
        trace_id: s.spanContext().traceId, span_id: s.spanContext().spanId, parent_span_id: s.parentSpanContext?.spanId,
        ms: Math.round(ms * 10) / 10, status: s.status.code, attributes: s.attributes,
      }))
    }
    done({ code: ExportResultCode.SUCCESS })
  }
  async shutdown() {}
}

export function startTelemetry(env = process.env): TracerProvider | undefined {
  const exporter = env.OTEL_EXPORTER_OTLP_ENDPOINT ? new OTLPTraceExporter() : env.OTEL === 'stderr' ? new StderrSpanExporter() : undefined
  if (!exporter) return undefined
  const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] })
  trace.setGlobalTracerProvider(provider)
  propagation.setGlobalPropagator(new W3CTraceContextPropagator())
  return provider
}
