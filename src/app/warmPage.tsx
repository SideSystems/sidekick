import { createElement, lazy, useState, type ComponentProps, type ComponentType } from "react";

/**
 * A page that loads on demand, like `lazy`, and can be loaded ahead with `warm`. A warmed page renders at once, where `lazy` always
 * suspends the first time, even with its code already here, and React then holds the page back for up to 300 ms.
 */
// `any` as in React's own `lazy`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function warmPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let ready: T | null = null;
  const fetchPage = () =>
    load().then((module) => {
      ready = module.default;
      return module;
    });
  const Lazy = lazy(fetchPage);
  function Page(props: ComponentProps<T>) {
    // Chosen once per mount: a page that began as the lazy one must not be mounted anew when its code arrives.
    const [Component] = useState(() => (ready ?? Lazy) as ComponentType<ComponentProps<T>>);
    return createElement(Component, props);
  }
  return Object.assign(Page, { warm: () => fetchPage().then(() => undefined) });
}
