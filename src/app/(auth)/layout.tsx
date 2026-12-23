import Image from "next/image";
import Link from "next/link";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-4 py-10">
      <Link
        href="/login"
        className="mb-8 flex items-center gap-2 text-base font-semibold tracking-tight text-neutral-900"
      >
        <Image
          src="/operayt-logo.jpg"
          alt="Operayt PH"
          width={32}
          height={32}
          className="h-8 w-8 rounded-lg object-contain"
        />
        Operayt PH
      </Link>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
