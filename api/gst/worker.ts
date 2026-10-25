import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseTabularFile, textToCandidate } from './extraction';

process.on('disconnect', () => process.exit(0));
process.on('message', async (job: any) => {
  try {
    const buffer = await readFile(job.path);
    if (['.csv', '.xlsx', '.json'].includes(job.ext)) {
      process.send?.({
        ok: true,
        ...(await parseTabularFile(buffer, job.ext, job.purpose)),
      });
      return;
    }
    let text = '',
      method = 'PDF text',
      images: Buffer[] = [];
    if (job.ext === '.pdf') {
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
      });
      try {
        const info = await parser.getInfo({ parsePageInfo: true });
        if (info.total > 20)
          throw new Error(
            'Use a PDF of at most 20 pages. Split large batches before uploading.',
          );
        if (
          info.pages.some(
            (p) =>
              !Number.isFinite(p.width) ||
              !Number.isFinite(p.height) ||
              p.width <= 0 ||
              p.height / p.width > 5,
          )
        )
          throw new Error(
            'Unsupported PDF page dimensions. Export standard portrait or landscape pages.',
          );
        const result = await parser.getText({ first: 20 });
        text = result.text;
        if (text.replace(/\s/g, '').length < 60) {
          if (info.total > 8)
            throw new Error(
              'Scanned PDFs are limited to 8 pages per upload. Split the document.',
            );
          const pages = await parser.getScreenshot({
            desiredWidth: 1500,
            first: 8,
            imageDataUrl: false,
            imageBuffer: true,
          });
          images = pages.pages.map((page) => Buffer.from(page.data));
        }
      } finally {
        await parser.destroy();
      }
    } else images = [buffer];
    if (images.length) {
      method = 'Local OCR · English';
      const { createWorker } = await import('tesseract.js'),
        require = createRequire(path.join(process.cwd(), 'package.json')),
        language = require('@tesseract.js-data/eng');
      const worker = await createWorker('eng', 1, {
        langPath: language.langPath,
        gzip: true,
        cacheMethod: 'none',
        workerPath:
          require.resolve('tesseract.js/src/worker-script/node/index.js'),
      });
      try {
        for (const image of images) {
          const result = await worker.recognize(image);
          text += `\n${result.data.text}`;
        }
      } finally {
        await worker.terminate();
      }
    }
    process.send?.({
      ok: true,
      ...textToCandidate(text, job.companyGSTIN),
      method,
    });
  } catch (error: any) {
    process.send?.({
      ok: false,
      error: String(error.message || 'Extraction failed').slice(0, 400),
    });
  }
});
