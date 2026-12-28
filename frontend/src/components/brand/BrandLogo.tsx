export interface BrandLogoProps {
  readonly showTagline?: boolean;
  readonly size?: "md" | "lg";
}

export function SweetyLeafIcon({ className = "h-6 w-6" }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M27.2 5.4C18.4 5.2 10.6 9.3 6.8 16.4c-1.7 3.2-2.2 6.8-1.6 10.2 3.4.6 7 .1 10.2-1.6C22.5 21.2 26.6 13.4 27.2 5.4Z"
        fill="#247348"
      />
      <path
        d="M7.8 24.4c4.3-4.6 9.6-8.9 15.8-12.5"
        stroke="#dcece0"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLogo({ showTagline = true, size = "md" }: BrandLogoProps) {
  const titleSize = size === "lg" ? "text-3xl" : "text-[1.75rem]";
  const iconSize = size === "lg" ? "h-8 w-8" : "h-7 w-7";

  return (
    <div>
      <div className="flex items-center gap-2">
        <SweetyLeafIcon className={iconSize} />
        <span
          className={`${titleSize} font-bold tracking-tight text-ink leading-none`}
        >
          sweety.
        </span>
      </div>
      {showTagline ? (
        <p className="mt-1.5 text-xs text-ink-muted leading-snug">
          Your personal glucose companion.
        </p>
      ) : null}
    </div>
  );
}
