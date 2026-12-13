"""Bounded PDF text extraction subprocess. Its input and output are in-memory pipes."""
import io
import os
import sys


def main():
    if os.name=="posix":
        import resource
        address_limit=384*1024*1024
        resource.setrlimit(resource.RLIMIT_AS,(address_limit,address_limit))
        resource.setrlimit(resource.RLIMIT_CPU,(6,6))
    try:
        from pypdf import PdfReader
    except ImportError:
        return 3
    data=sys.stdin.buffer.read(4*1024*1024+1)
    if len(data)>4*1024*1024:
        return 1
    try:
        reader=PdfReader(io.BytesIO(data),strict=True)
        if reader.is_encrypted or len(reader.pages)>25:
            return 2
        chunks=[]
        budget=96000
        for page in reader.pages:
            chunk=(page.extract_text() or "")[:min(16000,budget)]
            chunks.append(chunk)
            budget-=len(chunk)
            if budget<=0:
                break
        sys.stdout.buffer.write("\n".join(chunks).encode("utf8",errors="replace"))
    except Exception:
        return 1
    return 0


if __name__=="__main__":
    raise SystemExit(main())
