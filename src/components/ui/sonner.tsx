import { useTheme } from "#/lib/theme"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolved } = useTheme()

  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-[18px]" />
        ),
        info: (
          <InfoIcon className="size-[18px]" />
        ),
        warning: (
          <TriangleAlertIcon className="size-[18px]" />
        ),
        error: (
          <OctagonXIcon className="size-[18px]" />
        ),
        loading: (
          <Loader2Icon className="size-[18px] animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          // A little wider than sonner's 356 px, for the larger text below.
          "--width": "400px",
        } as React.CSSProperties
      }
      toastOptions={{
        // Larger than sonner's 13 px text and 24 px buttons, so a toast reads at a glance and its
        // button is easy to hit.
        classNames: {
          // A button goes under the text, at the right, so the text keeps the toast's width.
          toast: "cn-toast flex-wrap! gap-3! p-4! text-sm!",
          content: "min-w-0 grow basis-[calc(100%-2.5rem)]!",
          title: "text-sm! font-medium! leading-snug!",
          description: "text-sm! leading-snug! opacity-80",
          actionButton: "h-8! rounded-md! px-3! text-sm! font-medium!",
          cancelButton: "h-8! rounded-md! px-3! text-sm!",
          closeButton: "size-6!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
