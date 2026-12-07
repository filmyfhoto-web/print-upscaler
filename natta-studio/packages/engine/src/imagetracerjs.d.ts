// imagetracerjs ไม่มีไฟล์ประเภทของตัวเอง — ประกาศเฉพาะส่วนที่ใช้
declare module 'imagetracerjs' {
  const ImageTracer: {
    imagedataToSVG(img: { width: number; height: number; data: Uint8ClampedArray }, opts: Record<string, unknown>): string;
  };
  export default ImageTracer;
}
