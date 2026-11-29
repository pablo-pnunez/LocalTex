import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { projectsApi } from "@localtex/api-client";
import type { Project } from "@localtex/shared-types";

/** Primera página del último PDF compilado; mientras no la haya, una página genérica con el nombre. */
export function ProjectThumbnail({ project }: { project: Project }) {
  const url = project.thumbnailUrl;
  const { data: image } = useQuery({
    queryKey: ["thumbnail", url],
    queryFn: () => projectsApi.thumbnailBlob(url!),
    enabled: Boolean(url),
    staleTime: Infinity
  });
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!image) return;
    const objectUrl = URL.createObjectURL(image);
    setSrc(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
      setSrc(null);
    };
  }, [image]);

  if (src) return <img className="shelf-thumb-image" src={src} alt="" />;

  return (
    <span className="shelf-page">
      <span className="shelf-page-title">{project.name}</span>
      <span className="shelf-page-line" />
      <span className="shelf-page-line" />
      <span className="shelf-page-line" />
      <span className="shelf-page-line short" />
      <span className="shelf-page-figure" />
      <span className="shelf-page-line" />
      <span className="shelf-page-line short" />
    </span>
  );
}
