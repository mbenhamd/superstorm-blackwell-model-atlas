import type { ReactNode } from "react"

export function Diagram({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="lab-demo" aria-label={title}>
      <h3 className="lab-title">{title}</h3>
      {children}
    </section>
  )
}

export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { label: string; value: T }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="lab-control" role="group" aria-label={label}>
      <span className="lab-label">{label}</span>
      <div className="lab-choices">
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="lab-note" aria-live="polite">
      {children}
    </p>
  )
}
