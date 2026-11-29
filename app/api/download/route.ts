import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

export async function GET() {
  const baseDir = path.resolve(process.cwd(), 'public', 'downloads');
  const filePath = path.resolve(baseDir, 'noor-ai-project.zip');

  if (!filePath.startsWith(baseDir + path.sep)) {
    return NextResponse.json({ error: 'مسار غير صالح.' }, { status: 400 });
  }

  try {
    const buffer = await fs.readFile(filePath);
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="noor-ai-project.zip"',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'ملف الحزمة غير متوفر حالياً.' }, { status: 404 });
  }
}
