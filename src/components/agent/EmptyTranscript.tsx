import { Sparkles } from "lucide-react";

export const EmptyTranscript = () => {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <h2 className="text-lg font-semibold text-foreground">কী বানাতে চাও?</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        নিচে লিখে পাঠাও — আমি বানিয়ে দিচ্ছি।
      </p>
    </div>
  );
};
