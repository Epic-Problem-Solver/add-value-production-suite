declare module 'pdfmake/build/pdfmake.js' {
  interface PdfMakeItem {
    text: string
    pageBreak?: 'before'
    absolutePosition?: { x: number; y: number }
    fontSize?: number
    font?: string
  }

  interface PdfMakeDoc {
    pageSize: { width: number; height: number }
    pageMargins: number[]
    defaultStyle: { font: string; fontSize: number }
    info: {
      title: string
      author?: string
      creator?: string
      producer?: string
      creationDate?: Date
      modDate?: Date
    }
    content: PdfMakeItem[]
  }

  interface PdfMakeApi {
    addVirtualFileSystem(vfs: Record<string, string>): void
    setFonts(fonts: Record<string, { normal: string; bold: string; italics: string; bolditalics: string }>): void
    setUrlAccessPolicy(callback: (url: string) => boolean): void
    createPdf(doc: PdfMakeDoc): { getBuffer(): Promise<Uint8Array> }
  }

  const pdfMake: PdfMakeApi
  export default pdfMake
}
