"use client";

// Files someone has picked, on their way to the server: each shows a preview
// and its progress, and ends up as an upload the server can be pointed at.

import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioInfo, UploadRef } from "./types";
import { sendToBlob, sendToServer } from "./uploads";

export interface Attachment {
  key: string;
  file: File;
  preview?: string;
  progress: number;
  upload?: UploadRef;
  error?: string;
}

export function useAttachments(storage: StudioInfo["storage"], limit = 12) {
  const [list, setList] = useState<Attachment[]>([]);
  const held = useRef<Attachment[]>([]);
  useEffect(() => {
    held.current = list;
  }, [list]);
  // Previews are freed when the screen that showed them goes away.
  useEffect(
    () => () => {
      for (const a of held.current) if (a.preview) URL.revokeObjectURL(a.preview);
    },
    [],
  );

  const patch = useCallback((key: string, change: Partial<Attachment>) => {
    setList((all) => all.map((a) => (a.key === key ? { ...a, ...change } : a)));
  }, []);

  /** Start sending these files; returns the ones taken (the list has a limit). */
  const add = useCallback(
    (files: File[], only?: (file: File) => boolean): Attachment[] => {
      const room = Math.max(limit - held.current.length, 0);
      const fresh = files
        .filter((file) => !only || only(file))
        .slice(0, room)
        .map(
          (file): Attachment => ({
            key: `${file.size}-${Math.random().toString(36).slice(2)}`,
            file,
            preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
            progress: 0,
          }),
        );
      if (!fresh.length) return [];
      held.current = [...held.current, ...fresh];
      setList((all) => [...all, ...fresh]);
      const send = storage === "blob" ? sendToBlob : sendToServer;
      for (const item of fresh) {
        send(item.file, (progress) => patch(item.key, { progress }))
          .then((upload) => patch(item.key, { upload, progress: 1 }))
          .catch((failure: Error) => patch(item.key, { error: failure.message }));
      }
      return fresh;
    },
    [limit, patch, storage],
  );

  const remove = useCallback((key: string) => {
    setList((all) => {
      const gone = all.find((a) => a.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return all.filter((a) => a.key !== key);
    });
  }, []);

  const clear = useCallback(() => {
    setList((all) => {
      for (const a of all) if (a.preview) URL.revokeObjectURL(a.preview);
      return [];
    });
  }, []);

  return { list, add, remove, clear, uploading: list.some((a) => !a.upload && !a.error) };
}
