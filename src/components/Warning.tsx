/** A yellow note: something works, but there is a better or safer way. */
import type { ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Warning({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div role="note" className={cn('flex gap-2.5 rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2.5 text-sm text-amber-100', className)}>
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
      <div>
        {title && <p className="font-medium text-amber-200">{title}</p>}
        <div className={cn(title && 'mt-0.5')}>{children}</div>
      </div>
    </div>
  )
}
