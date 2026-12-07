import type { CallSheetView } from '../callsheet/document'

export function CallSheetPreview({
  view,
  layout,
}: {
  view: CallSheetView
  layout: 'desktop' | 'phone' | 'print'
}) {
  return (
    <div className={`call-sheet-preview call-sheet-preview-${layout}`} data-call-sheet-preview={layout}>
      {view.blocks.map((block, index) => {
        if (block.kind === 'table') {
          return (
            <table key={index}>
              <thead>
                <tr>
                  {block.header.map((cell) => (
                    <th key={cell} scope="col">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{cell.text}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
        return (
          <p key={index} className={block.role === 'body' ? undefined : `call-sheet-preview-${block.role}`}>
            {block.text}
          </p>
        )
      })}
    </div>
  )
}
