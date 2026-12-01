// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { courseDocumentPreview as preview } from '../courseDocumentPreview';
const api = 'https://storage.example.test';
const site = 'https://school.example.test';
const bases = [api, site];
const asset = '/storage/v1/object/public/presentations/11111111-1111-4111-8111-111111111111/synthetic.pptx';

describe('public uploaded PPTX preview boundary', () => {
  it.each([
    asset,
    asset.replace('/storage/v1/', '/sb-storage/'),
    asset.replace('synthetic.pptx', 'synthetic.PPTX'),
    asset.replace('synthetic.pptx', 'nested/synthetic.pptx'),
  ])('opens a known public presentations PPTX using the existing Office viewer: %s', (path) => {
    const source = api + path;
    const result = preview(source, 'pptx', bases, site);
    expect(result.mode).toBe('public_office');
    expect(result.sourceUrl).toBe(source);
    expect(new URL(result.previewUrl!).origin).toBe('https://view.officeapps.live.com');
    expect(new URL(result.previewUrl!).searchParams.get('src')).toBe(source);
  });

  it.each(['?token=SYNTHETIC_PRIVATE_TOKEN', '?download=1', '#capability'])('never forwards query or fragment data: %s', (suffix) => {
    expect(preview(api + asset + suffix, 'pptx', bases, site).previewUrl).toBeNull();
  });

  it.each([
    asset.replace('/object/public/', '/object/sign/') + '?token=SYNTHETIC_PRIVATE_TOKEN',
    asset.replace('/object/public/', '/object/authenticated/'),
    asset.replace('/presentations/', '/org-documents/'),
    asset.replace('/presentations/', '/student-documents/'),
    asset.replace('/presentations/', '/library-files/'),
    asset.replace('/presentations/', '/presentations-private/'),
  ])('keeps every non-public-presentation path direct-only: %s', (path) => {
    const result = preview(api + path, 'pptx', bases, site);
    expect(result.mode).toBe('direct_only');
    expect(result.previewUrl).toBeNull();
  });

  it.each(['ppt', 'odp', 'docx', 'xlsx'])('does not silently add another presentation format: %s', (extension) => {
    expect(preview(api + asset.replace('.pptx', '.' + extension), extension, bases, site).previewUrl).toBeNull();
  });

  it.each(['synthetic.pdf', 'synthetic.ppt', 'synthetic.pptx.exe'])('requires the actual public asset extension to be PPTX: %s', (name) => {
    expect(preview(api + asset.replace('synthetic.pptx', name), 'pptx', bases, site).previewUrl).toBeNull();
  });

  it.each(['%', '%00secret.pptx', '%252e%252e%252fsynthetic.pptx', '%5csynthetic.pptx'])('keeps malformed or encoded traversal/control data out of external viewers: %s', (name) => {
    expect(preview(api + asset.replace('synthetic.pptx', name), 'pptx', bases, site).mode).not.toBe('public_office');
  });

  it('does not accept an unrelated origin or a public object missing its course folder', () => {
    expect(preview('https://other.example.test' + asset, 'pptx', bases, site).previewUrl).toBeNull();
    expect(preview(api + '/storage/v1/object/public/presentations/synthetic.pptx', 'pptx', bases, site).previewUrl).toBeNull();
  });

  it('preserves public course-file Office preview and native private PDF handling', () => {
    const document = api + '/storage/v1/object/public/course-files/course/synthetic.docx';
    expect(preview(document, 'docx', bases, site).mode).toBe('public_office');
    const pdf = api + '/sb-storage/object/sign/org-documents/org/synthetic.pdf?token=SYNTHETIC_PRIVATE_TOKEN';
    expect(preview(pdf, 'pdf', bases, site)).toEqual({mode:'native_pdf', sourceUrl:pdf, previewUrl:pdf});
  });
});
