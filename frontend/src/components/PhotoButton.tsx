import { type ReactNode, useRef } from "react";
import { shrinkPhoto } from "../api";

/** Opens the phone's own camera, which focuses better up close than a web page can. */
export function PhotoButton({
  children, onPhoto, onError, className, disabled,
}: {
  children: ReactNode;
  onPhoto: (photo: Blob) => void;
  onError: (error: unknown) => void;
  className?: string;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) await shrinkPhoto(file).then(onPhoto, onError);
        }}
      />
    </>
  );
}
