import { type ReactNode, useEffect, useRef } from 'react'
import CircleCloseButton from './CircleCloseButton'

interface IMobileFilterSidebar {
  id: string
  children: ReactNode
  onClose: () => void
}

export default function MobileFilterSidebar({
  id,
  onClose,
  children,
}: Readonly<IMobileFilterSidebar>) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return

    const previousOverflow = document.body.style.overflowY

    dialog.showModal()
    document.body.style.overflowY = 'hidden'

    return () => {
      dialog.close()
      document.body.style.overflowY = previousOverflow
    }
  }, [])

  const dismiss = () => {
    dialogRef.current?.close()
    onClose()
  }

  return (
    <dialog
      id={id}
      ref={dialogRef}
      aria-label="Filters"
      className="bg-primary shadow-primary fixed inset-y-0 left-0 m-0 h-dvh max-h-dvh w-[266px] max-w-full overflow-y-auto overscroll-contain p-0 backdrop:bg-black/40 max-[500px]:w-full"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          dismiss()
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div className="min-h-full p-4">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-4XL text-primary font-medium">Filters</h2>
          <CircleCloseButton id="close-sidebar" onClick={dismiss} />
        </div>
        {children}
      </div>
    </dialog>
  )
}
