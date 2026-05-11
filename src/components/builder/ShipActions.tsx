import { GithubButton } from "./GithubButton";
import { BuildApkButton } from "./BuildApkButton";

interface Props {
  projectId: string;
}

export function ShipActions({ projectId }: Props) {
  return (
    <>
      <GithubButton projectId={projectId} />
      <BuildApkButton projectId={projectId} />
    </>
  );
}
