import Link from 'next/link';
import type { ReactNode } from 'react';

type CustomerOrderProductLinkProps = Readonly<{
  slug: string;
  className: string;
  ariaLabel?: string;
  children: ReactNode;
}>;

export function CustomerOrderProductLink({
  slug,
  className,
  ariaLabel,
  children,
}: CustomerOrderProductLinkProps) {
  return slug ? (
    <Link href={`/products/${slug}`} className={className} aria-label={ariaLabel}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}
