import mammoth from 'mammoth';
import { Fail } from '../http';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
// Turns uploaded files into Gemini parts.
export async function fileParts(files: Express.Multer.File[]): Promise<object[]> {
  if (!files.length) throw new Fail(400, 'Add a file');
  if (files.reduce((n, f) => n + f.size, 0) > 14e6) throw new Fail(400, 'Files must total under 14 MB');
  const parts: object[] = [];
  for (const f of files) {
    if (['application/pdf', 'image/png', 'image/jpeg'].includes(f.mimetype)) parts.push({ inline_data: { mime_type: f.mimetype, data: f.buffer.toString('base64') } });
    else if (f.mimetype === 'text/plain') parts.push({ text: f.buffer.toString('utf8') });
    else if (f.mimetype === DOCX) parts.push({ text: (await mammoth.extractRawText({ buffer: f.buffer })).value });
    else throw new Fail(400, 'Use PDF, DOCX, TXT, JPG or PNG');
  }
  return parts;
}
