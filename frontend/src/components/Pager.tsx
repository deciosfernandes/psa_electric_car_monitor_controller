export const PAGE_SIZE = 25

/** Query string for page `page`; asks one extra row so `hasNext` needs no count endpoint. */
export const pageQuery = (page: number) => `limit=${PAGE_SIZE + 1}&offset=${page * PAGE_SIZE}`

/** Previous/next buttons; hidden when everything fits on one page. */
export function Pager({ page, hasNext, onPage }: { page: number; hasNext: boolean; onPage: (p: number) => void }) {
  if (page === 0 && !hasNext) return null
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-xs">
      <button className="btn !px-2 !py-1 !text-xs" disabled={page === 0} onClick={() => onPage(page - 1)}>
        Anterior
      </button>
      <span className="text-muted">Página {page + 1}</span>
      <button className="btn !px-2 !py-1 !text-xs" disabled={!hasNext} onClick={() => onPage(page + 1)}>
        Seguinte
      </button>
    </div>
  )
}
