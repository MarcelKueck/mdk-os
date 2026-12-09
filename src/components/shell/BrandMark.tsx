import Image from "next/image";

/** The website's mark with the app name. */
export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Image src="/icons/mark.png" alt="" width={240} height={116} priority className="h-[1.125rem] w-auto" />
      {compact ? null : (
        <span className="text-[0.9375rem] font-semibold tracking-tight text-text-primary">MDK OS</span>
      )}
    </span>
  );
}
