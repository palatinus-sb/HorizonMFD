import { Button, type ButtonProps } from "antd";
import type { MouseEvent } from "react";
import { useNavigate } from "react-router";

type Props = Omit<ButtonProps, "href"> & { to: string };

/**
 * An antd Button that is a client-side link: a real <a href> (middle-click and "open in new tab" work), navigating
 * in the app on a plain click.
 */
export function LinkButton({ to, onClick, target, ...rest }: Props) {
  const navigate = useNavigate();
  const handleClick = (e: MouseEvent<HTMLElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || target || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void navigate(to);
  };
  return <Button {...rest} href={to} target={target} onClick={handleClick} />;
}
