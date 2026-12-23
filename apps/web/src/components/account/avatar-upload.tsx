"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Trash2Icon, UploadIcon } from "lucide-react";
import { FormError } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { playSound } from "@/lib/preferences";
import { send, type SendResult } from "@/lib/send";

const SIZE = 512;
const MAX_BYTES = 10 * 1024 * 1024;

/** Recorta no centro e reduz para 512×512. Redesenhar também remove dados ocultos da foto, como a localização. */
async function prepare(file: File): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  canvas
    .getContext("2d")
    ?.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
}

export function AvatarUpload({ hasAvatar }: { hasAvatar: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState("");

  async function run(action: () => Promise<SendResult<unknown>>, success: string) {
    setBusy(true);
    setError(undefined);
    setNotice("");
    const result = await action();
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setNotice(success);
    playSound();
    router.refresh();
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("A imagem passa de 10 MB. Escolha uma menor.");
    void run(async () => {
      const image = await prepare(file);
      return image
        ? send("PUT", "/account/avatar", image)
        : { ok: false, message: "Não deu para abrir esta imagem. Use JPEG, PNG ou WebP.", fields: {} };
    }, "Foto atualizada.");
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Escolher foto"
          tabIndex={-1}
          className="sr-only"
          onChange={handleFile}
        />
        <Button variant="secondary" aria-disabled={busy} onClick={() => !busy && inputRef.current?.click()}>
          <UploadIcon data-icon="inline-start" aria-hidden="true" />
          {busy ? "Aguarde…" : "Enviar foto"}
        </Button>
        {hasAvatar ? (
          <Button
            variant="ghost"
            aria-disabled={busy}
            onClick={() => !busy && run(() => send("DELETE", "/account/avatar"), "Foto removida.")}
          >
            <Trash2Icon data-icon="inline-start" aria-hidden="true" />
            Remover foto
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">JPEG, PNG ou WebP de até 10&nbsp;MB. A foto é cortada em um quadrado.</p>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {notice}
      </p>
    </div>
  );
}
