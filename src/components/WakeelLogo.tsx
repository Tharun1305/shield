interface WakeelLogoProps {
  size?: number;
  className?: string;
}

export function WakeelLogo({ size = 28, className = '' }: WakeelLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill="var(--btn-primary-bg)"
      />
      <path
        d="M8.5 11.2L12.1 21.2L16 13.4L19.9 21.2L23.5 11.2"
        stroke="var(--btn-primary-text)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
