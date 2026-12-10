/**
 * Implements ADR 00-016: Search Surface — public pages carry structured
 * data in JSON-LD form — and validates the security-sensitive serialization
 * boundary of that structured data. The component intentionally uses
 * `dangerouslySetInnerHTML`; these tests prove the `<` escaping prevents a
 * payload from closing the script element while remaining valid JSON.
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import JsonLd from '@/components/seo/json-ld';

/**
 * Render one JSON-LD graph and extract the exact script-body payload.
 *
 * @param data - The structured-data graph passed to the component.
 * @returns The raw script body as it would be embedded in HTML.
 */
function renderJsonLdBody(data: Record<string, unknown>): string {
  const html = renderToStaticMarkup(createElement(JsonLd, { data }));
  const match = html.match(
    /^<script type="application\/ld\+json">([\s\S]*)<\/script>$/
  );
  expect(match).not.toBeNull();
  return match?.[1] ?? '';
}

describe('JsonLd script breakout prevention (ADR 00-016)', () => {
  it('escapes a closing-script payload so it cannot terminate the JSON-LD element', () => {
    const payload = '</script><script>alert(1)</script>';
    const body = renderJsonLdBody({ title: payload });

    // The body contains no literal `<`, so the literal attack string cannot
    // become HTML markup even though the component uses inner HTML.
    expect(body).not.toContain('<');
    expect(body).not.toContain('</script>');
    expect(body).toContain('\\u003c/script>');
  });

  it('keeps escaped payloads valid JSON with the original text after parsing', () => {
    const payload = '</script><script>alert(1)</script>';
    const body = renderJsonLdBody({ title: payload });

    expect(JSON.parse(body)).toEqual({ title: payload });
  });

  it('escapes every less-than character across nested object and array values', () => {
    const body = renderJsonLdBody({
      nested: [{ html: '<img src=x onerror=alert(1)>', closer: '</script>' }],
      plain: 'safe',
    });

    expect(body).not.toContain('<');
    expect(JSON.parse(body)).toEqual({
      nested: [{ html: '<img src=x onerror=alert(1)>', closer: '</script>' }],
      plain: 'safe',
    });
  });
});
