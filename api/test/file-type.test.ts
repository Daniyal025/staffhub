import { detectFileType, FILE_TYPES, safeFileName } from '../src/lib/file-type';

const latin1 = (text: string): Buffer => Buffer.from(text, 'latin1');
const zip = (...names: string[]): Buffer =>
  Buffer.concat([latin1('PK\x03\x04'), latin1(`\x14\x00${names.join('\x00')}`)]);

describe('detectFileType', () => {
  it('detects each accepted type from its bytes', () => {
    expect(detectFileType(latin1('%PDF-1.7\n%...'))).toBe('pdf');
    expect(detectFileType(zip('[Content_Types].xml', 'word/document.xml'))).toBe('docx');
    expect(detectFileType(zip('[Content_Types].xml', 'xl/workbook.xml'))).toBe('xlsx');
    expect(detectFileType(zip('[Content_Types].xml', 'ppt/presentation.xml'))).toBe('pptx');
    expect(detectFileType(Buffer.from('89504e470d0a1a0a00', 'hex'))).toBe('png');
    expect(detectFileType(Buffer.from('ffd8ffe000', 'hex'))).toBe('jpeg');
    expect(detectFileType(latin1('RIFF\x00\x00\x00\x00WEBPVP8 '))).toBe('webp');
  });

  it('refuses anything else, whatever it claims to be', () => {
    expect(detectFileType(latin1('<html><body>hi</body></html>'))).toBeNull();
    expect(detectFileType(latin1('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
    expect(detectFileType(zip('word/document.xml'))).toBeNull();
    expect(detectFileType(zip('[Content_Types].xml', 'other/thing.xml'))).toBeNull();
  });

  it('maps every type to an extension and a content type', () => {
    expect(FILE_TYPES.pdf).toEqual({ extension: 'pdf', contentType: 'application/pdf' });
    expect(FILE_TYPES.docx.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(FILE_TYPES.xlsx.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(FILE_TYPES.pptx.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    expect(FILE_TYPES.jpeg.extension).toBe('jpg');
  });
});

describe('safeFileName', () => {
  it('keeps only the last path part and drops control characters', () => {
    expect(safeFileName('../../etc/pass\u0007wd.pdf', 'pdf')).toBe('passwd.pdf');
    expect(safeFileName(['C:', 'Users', 'a', 'report.docx'].join('\\'), 'docx')).toBe(
      'report.docx',
    );
  });

  it('falls back to file.<extension> when nothing is left', () => {
    expect(safeFileName('   ', 'png')).toBe('file.png');
    expect(safeFileName(undefined, 'jpeg')).toBe('file.jpg');
    expect(safeFileName('dir/', 'pdf')).toBe('file.pdf');
  });

  it('cuts a long name to 255 characters and keeps its extension', () => {
    const name = safeFileName(`${'a'.repeat(300)}.pdf`, 'pdf');
    expect(name).toHaveLength(255);
    expect(name.endsWith('.pdf')).toBe(true);
  });

  it('ends the name with the extension of the type its bytes were detected as', () => {
    expect(safeFileName('payroll.html', 'pdf')).toBe('payroll.html.pdf');
    expect(safeFileName('report', 'pdf')).toBe('report.pdf');
    expect(safeFileName('Report.PDF', 'pdf')).toBe('Report.PDF');
    expect(safeFileName('photo.jpeg', 'jpeg')).toBe('photo.jpeg');
    expect(safeFileName('photo.JPG', 'jpeg')).toBe('photo.JPG');
    expect(safeFileName('sheet.xlsx', 'docx')).toBe('sheet.xlsx.docx');
  });

  it('drops format characters such as a right-to-left override', () => {
    expect(safeFileName('invoice‮fdp.exe', 'pdf')).toBe('invoicefdp.exe.pdf');
    expect(safeFileName('a​b﻿.png', 'png')).toBe('ab.png');
  });

  it('keeps the detected extension when it cuts a long name', () => {
    const name = safeFileName(`${'a'.repeat(300)}.txt`, 'pdf');
    expect(name).toHaveLength(255);
    expect(name.endsWith('.txt.pdf')).toBe(false);
    expect(name.endsWith('.pdf')).toBe(true);
  });
});
