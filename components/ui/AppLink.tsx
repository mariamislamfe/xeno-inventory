import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Same as `next/link`, but it does not load the target page in advance.
 * Tables here show dozens of orders, and each link was running the order page
 * on the server (and calling Shopify) even when nobody opened it.
 */
export default function AppLink(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
