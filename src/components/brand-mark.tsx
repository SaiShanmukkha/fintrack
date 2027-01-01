import Image from 'next/image';

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <Image
        className="brand-mark-image"
        src="/brand-mark.webp"
        alt=""
        width={128}
        height={128}
        sizes="39px"
        loading="eager"
        unoptimized
      />
    </span>
  );
}
