export const PAGE_SIZE = 25

/** Query string for page `page`; asks one extra row so `hasNext` needs no count endpoint. */
export const pageQuery = (page: number) => `limit=${PAGE_SIZE + 1}&offset=${page * PAGE_SIZE}`
