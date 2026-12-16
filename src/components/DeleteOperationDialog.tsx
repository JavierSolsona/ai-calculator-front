import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import { formatExpression, type Operation } from '../api/operations'

interface DeleteOperationDialogProps {
  /** The operation to delete; kept while the dialog animates closed. */
  operation: Operation | null
  open: boolean
  deleting: boolean
  error: string | null
  /** False after a delete: the row's button is gone, so the page moves focus itself. */
  restoreFocus: boolean
  onCancel: () => void
  onConfirm: () => void
  onExited: () => void
}

/** Confirmation before a soft delete. Cancel or Escape closes it without a request. */
export default function DeleteOperationDialog({
  operation,
  open,
  deleting,
  error,
  restoreFocus,
  onCancel,
  onConfirm,
  onExited,
}: DeleteOperationDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!deleting) onCancel()
      }}
      aria-labelledby="delete-title"
      aria-describedby="delete-description"
      disableRestoreFocus={!restoreFocus}
      slotProps={{ transition: { onExited } }}
    >
      <DialogTitle id="delete-title">Delete operation?</DialogTitle>
      <DialogContent>
        <DialogContentText id="delete-description">
          {operation && `${formatExpression(operation.expression)} = ${operation.result}`}
        </DialogContentText>
        {error && (
          <p className="history__dialog-error" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={deleting}>
          Cancel
        </Button>
        <Button color="error" variant="contained" onClick={onConfirm} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
