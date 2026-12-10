import type { ReactElement } from 'react';

interface JsonLdProps {
  /**
   * One schema.org object or a list of objects. The type deliberately stays
   * schema-agnostic because the storefront emits a small, explicit set of
   * JSON-LD graphs without adding a schema typing dependency.
   */
  data: Record<string, unknown> | Record<string, unknown>[];
}

/**
 * Implements ADR 00-016: Search Surface — public pages carry
 * machine-readable structured data in JSON-LD form.
 *
 * Render schema.org JSON-LD as a native script tag, the placement the
 * Next.js 16 JSON-LD guide recommends. `JSON.stringify` output is XSS-safe
 * for this context only after escaping `<`: the replacement prevents a
 * string value from closing the script element while remaining valid JSON.
 *
 * @param data - The JSON-LD object graph to serialize.
 * @returns A script element carrying the sanitized structured data.
 */
export default function JsonLd({ data }: JsonLdProps): ReactElement {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, '\\u003c'),
      }}
    />
  );
}
