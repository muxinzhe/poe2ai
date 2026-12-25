import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import zlib from 'node:zlib';
import {
  decodeBuildCode,
  encodeBuildCode,
  fetchBuildFromUrl,
  resolveExternalUrl,
} from '../src/services/importers.js';

const SAMPLE_XML = '<PathOfBuilding2><Build level="82" className="Witch"/></PathOfBuilding2>';

describe('importers', () => {
  it('round-trips XML through encodeBuildCode and decodeBuildCode', () => {
    const code = encodeBuildCode(SAMPLE_XML);
    assert.ok(!code.includes('+'), 'should be base64url safe (+)');
    assert.ok(!code.includes('/'), 'should be base64url safe (/)');
    assert.ok(!code.includes('='), 'should omit base64url padding');
    assert.equal(decodeBuildCode(code), SAMPLE_XML);
  });

  it('decodes raw XML, wrapped base64url, standard base64, raw deflate, and gzip', () => {
    assert.equal(decodeBuildCode(`  \n${SAMPLE_XML}\n `), SAMPLE_XML);

    const zlibB64 = zlib.deflateSync(Buffer.from(SAMPLE_XML, 'utf8')).toString('base64');
    const wrapped = `${zlibB64.slice(0, 12)}\n  ${zlibB64.slice(12)}  `;
    assert.equal(decodeBuildCode(wrapped), SAMPLE_XML);

    const rawDeflate = zlib.deflateRawSync(Buffer.from(SAMPLE_XML, 'utf8')).toString('base64url');
    assert.equal(decodeBuildCode(rawDeflate), SAMPLE_XML);

    const gzipped = zlib.gzipSync(Buffer.from(SAMPLE_XML, 'utf8')).toString('base64url');
    assert.equal(decodeBuildCode(gzipped), SAMPLE_XML);
  });

  it('rejects empty or invalid build codes', () => {
    assert.throws(() => decodeBuildCode('   '), /empty/i);
    assert.throws(() => decodeBuildCode('not*valid*code!'), /Invalid/i);
    const nonXml = zlib.deflateSync(Buffer.from('hello world', 'utf8')).toString('base64url');
    assert.throws(() => decodeBuildCode(nonXml), /XML/i);
  });

  it('resolves all supported external URLs and pob2:// URIs', () => {
    const cases: Array<[string, { site: string; downloadUrl: string }]> = [
      [
        'https://poe.ninja/poe2/pob/abc123',
        { site: 'poe.ninja', downloadUrl: 'https://poe.ninja/poe2/pob/raw/abc123' },
      ],
      [
        'https://poe2.ninja/pob/xyz789?tab=skills#top',
        { site: 'poe.ninja', downloadUrl: 'https://poe.ninja/poe2/pob/raw/xyz789' },
      ],
      [
        'https://poe.ninja/poe2/pob/raw/alreadyraw',
        { site: 'poe.ninja', downloadUrl: 'https://poe.ninja/poe2/pob/raw/alreadyraw' },
      ],
      [
        'pob2://poeninja/ninjaId',
        { site: 'poe.ninja', downloadUrl: 'https://poe.ninja/poe2/pob/raw/ninjaId' },
      ],
      [
        'https://pobb.in/AbCdEf12',
        { site: 'pobb.in', downloadUrl: 'https://pobb.in/pob/AbCdEf12' },
      ],
      [
        'https://pobb.in/pob/AbCdEf12',
        { site: 'pobb.in', downloadUrl: 'https://pobb.in/pob/AbCdEf12' },
      ],
      [
        'pob2://pobbin/AbCdEf12',
        { site: 'pobb.in', downloadUrl: 'https://pobb.in/pob/AbCdEf12' },
      ],
      [
        'https://maxroll.gg/poe2/pob/mroll1',
        { site: 'maxroll.gg', downloadUrl: 'https://maxroll.gg/poe2/api/pob/mroll1' },
      ],
      [
        'pob2://Maxroll/mroll1',
        { site: 'maxroll.gg', downloadUrl: 'https://maxroll.gg/poe2/api/pob/mroll1' },
      ],
      [
        'https://pob.codes/b/code_1-2',
        { site: 'pob.codes', downloadUrl: 'https://api.pob.codes/code_1-2/raw' },
      ],
      [
        'https://pob.codes/b/code_1-2?foo=bar',
        { site: 'pob.codes', downloadUrl: 'https://api.pob.codes/code_1-2/raw' },
      ],
      [
        'pob2://pobcodes/code_1-2',
        { site: 'pob.codes', downloadUrl: 'https://api.pob.codes/code_1-2/raw' },
      ],
      [
        'https://poe2db.tw/pob/db123',
        { site: 'poe2db.tw', downloadUrl: 'https://poe2db.tw/pob/db123/raw' },
      ],
      [
        'https://poe2db.tw/pob/db123/raw',
        { site: 'poe2db.tw', downloadUrl: 'https://poe2db.tw/pob/db123/raw' },
      ],
      [
        'pob2://poe2db/db123',
        { site: 'poe2db.tw', downloadUrl: 'https://poe2db.tw/pob/db123/raw' },
      ],
      [
        'https://pastebin.com/Ab12Cd34',
        { site: 'pastebin.com', downloadUrl: 'https://pastebin.com/raw/Ab12Cd34' },
      ],
      [
        'https://pastebinp.com/Ef56Gh78',
        { site: 'pastebinp.com', downloadUrl: 'https://pastebinp.com/raw/Ef56Gh78' },
      ],
      [
        'https://rentry.co/mybuild',
        { site: 'rentry.co', downloadUrl: 'https://rentry.co/paste/mybuild/raw' },
      ],
      [
        'https://rentry.co/paste/mybuild/raw',
        { site: 'rentry.co', downloadUrl: 'https://rentry.co/paste/mybuild/raw' },
      ],
    ];

    for (const [input, expected] of cases) {
      assert.deepEqual(resolveExternalUrl(input), expected, `Failed for ${input}`);
    }

    assert.equal(resolveExternalUrl('https://example.com/build/123'), null);
    assert.equal(resolveExternalUrl('pob2://unknown/123'), null);
  });

  it('fetches and decodes build code from a resolved URL', async () => {
    const encoded = encodeBuildCode(SAMPLE_XML);
    let requestedUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      requestedUrl = String(input);
      return new Response(encoded, { status: 200 });
    };

    const result = await fetchBuildFromUrl('https://pobb.in/demo123', mockFetch);
    assert.equal(requestedUrl, 'https://pobb.in/pob/demo123');
    assert.equal(result.site, 'pobb.in');
    assert.equal(result.downloadUrl, 'https://pobb.in/pob/demo123');
    assert.equal(result.xml, SAMPLE_XML);
  });

  it('throws clear errors on unsupported URL or upstream HTTP error', async () => {
    await assert.rejects(() => fetchBuildFromUrl('https://example.com/nope'), /Unsupported build URL/);
    const mockFetch: typeof fetch = async () =>
      new Response('Not found', { status: 404, statusText: 'Not Found' });
    await assert.rejects(() => fetchBuildFromUrl('https://pobb.in/missing', mockFetch), /HTTP 404/);
  });
});
