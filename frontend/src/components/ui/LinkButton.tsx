import { Link, type LinkProps } from "react-router-dom";

import styles from "./Button.module.css";

interface LinkButtonProps extends LinkProps {
  variant?: "primary" | "secondary" | "danger";
}

/** A link that looks like a Button: for moving to another page, where a <button> would be wrong. */
export function LinkButton({ variant = "primary", className = "", ...rest }: LinkButtonProps) {
  return <Link className={`${styles.button} ${styles[variant]} ${className}`} {...rest} />;
}
