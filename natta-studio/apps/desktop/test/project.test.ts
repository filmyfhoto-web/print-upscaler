import { describe, expect, it } from 'vitest';
import { createEmptyDocument, collectAssetRefs, type ImageLayer } from '@natta/shared';
import { remapAssets, serializeProject, loadProjectText } from '../src/lib/project';
import { DEFAULT_META } from '../src/store/app';

const img = (id: string, src: string): ImageLayer => ({
  id, name: id, role: 'photo', type: 'image', src, x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1,
  locked: false, visible: true, flipX: false, flipY: false, shadow: null,
  crop: null, adjust: null, preserveOriginal: true, mask: 'none', cornerRadius: 0,
} as unknown as ImageLayer);

describe('project files', () => {
  it('remaps local asset ids to server ids without touching the original', () => {
    const doc = createEmptyDocument('งาน', 100, 100);
    doc.layers.push(img('a', 'asset:local_aaa'), img('b', 'asset:srv123'));
    const out = remapAssets(doc, { local_aaa: 'srvNEW' });
    expect(collectAssetRefs(out).sort()).toEqual(['srvNEW', 'srv123'].sort());
    expect((doc.layers[0] as ImageLayer).src).toBe('asset:local_aaa');
  });

  it('serializes and reopens a .natta project with Thai text and job info intact', async () => {
    const doc = createEmptyDocument('ป้ายงานบวช', 1200, 600);
    doc.requiredTexts = ['ขอเชิญร่วมงานอุปสมบท'];
    doc.layers.push({ id: 't', name: '', role: 'text', type: 'text', text: 'ขอเชิญร่วมงานอุปสมบท', x: 0, y: 0, width: 800, height: 100, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, shadow: null, fontFamily: 'Prompt', fontSize: 72, fontWeight: 600, fontStyle: 'normal', fill: '#102A43', textAlign: 'center', lineHeight: 1.2, charSpacing: 0, underline: false, strokes: [], curve: 0 });
    const meta = { ...DEFAULT_META, customerName: 'คุณสมศรี', jobNo: 'NT-0001', status: 'review' as const };
    const text = await serializeProject(doc, meta);
    const { doc: back, meta: m2 } = await loadProjectText(text);
    expect(back).toEqual(doc);
    expect(m2.customerName).toBe('คุณสมศรี');
    expect(m2.jobNo).toBe('NT-0001');
  });

  it('rejects files that are not NATTA projects', async () => {
    await expect(loadProjectText('{"hello":1}')).rejects.toThrow();
    await expect(loadProjectText('not json')).rejects.toThrow();
  });
});
