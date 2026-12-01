import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useT } from '../i18n'

/** Previous/next buttons; hidden when everything fits on one page. */
export function Pager({ page, hasNext, onPage }: { page: number; hasNext: boolean; onPage: (p: number) => void }) {
  const t = useT()
  if (page === 0 && !hasNext) return null
  return (
    <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center', justifyContent: 'flex-end' }}>
      <Button size="small" variant="outlined" color="inherit" disabled={page === 0} onClick={() => onPage(page - 1)}>
        {t('pager.previous')}
      </Button>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {t('pager.page', { n: page + 1 })}
      </Typography>
      <Button size="small" variant="outlined" color="inherit" disabled={!hasNext} onClick={() => onPage(page + 1)}>
        {t('pager.next')}
      </Button>
    </Stack>
  )
}
