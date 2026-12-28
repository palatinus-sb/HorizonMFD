import { Card } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router";

interface Props {
  to: string;
  icon: ReactNode;
  title: string;
  description: string;
  /** Below the description, e.g. a status line. */
  children?: ReactNode;
}

/** A card that is a link to a page as a whole. */
export function NavCard({ to, icon, title, description, children }: Props) {
  return (
    <Link to={to}>
      <Card hoverable className="nav-card" style={{ height: "100%" }}>
        <Card.Meta avatar={<span style={{ fontSize: 22 }}>{icon}</span>} title={title} description={description} />
        {children}
      </Card>
    </Link>
  );
}
