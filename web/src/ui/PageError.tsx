import { Button, Result } from "antd";
import { errorMessage } from "../api";

const reload = () => window.location.reload();

/** A page that failed to load or to render. A reload also fetches the new files after an app update. */
export function PageError({ error }: { error: unknown }) {
  return (
    <Result
      status="error"
      title="This page stopped working"
      subTitle={errorMessage(error)}
      extra={[
        <Button key="reload" type="primary" onClick={reload}>
          Reload
        </Button>,
        <Button key="home" href="/">
          Home
        </Button>,
      ]}
    />
  );
}
