import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Sparkles, Zap, Smartphone, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MobileLayout } from "@/components/mobile/MobileLayout";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const SLIDES = [
  {
    icon: Sparkles,
    title: "Build with AI",
    body: "Describe your app in plain words. Our AI ships full code, design and database.",
  },
  {
    icon: Zap,
    title: "Live preview",
    body: "Every change rebuilds instantly. Tap to refine, swipe to compare versions.",
  },
  {
    icon: Smartphone,
    title: "Ship to Play Store",
    body: "Generate a real APK from your app. Push it to Google Play in minutes.",
  },
];

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const navigate = useNavigate();
  const finish = () => {
    haptic("success");
    localStorage.setItem("onboarded", "1");
    navigate("/auth", { replace: true });
  };
  const next = () => {
    haptic("selection");
    if (step < SLIDES.length - 1) setStep(step + 1);
    else finish();
  };
  const Slide = SLIDES[step];
  const Icon = Slide.icon;

  return (
    <MobileLayout>
      <div className="flex flex-col h-[100dvh] p-6">
        <div className="flex justify-end">
          <button onClick={finish} className="text-sm text-muted-foreground active:scale-95 transition-transform">
            Skip
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-6">
          <div className="h-24 w-24 rounded-3xl bg-primary/10 grid place-items-center">
            <Icon className="h-12 w-12 text-primary" strokeWidth={1.6} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{Slide.title}</h1>
          <p className="text-muted-foreground max-w-xs">{Slide.body}</p>
        </div>
        <div className="flex items-center justify-center gap-2 mb-6">
          {SLIDES.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30",
              )}
            />
          ))}
        </div>
        <Button size="lg" className="h-12 rounded-full active:scale-95 transition-transform" onClick={next}>
          {step < SLIDES.length - 1 ? "Next" : "Get started"}
          <ArrowRight className="h-4 w-4 ml-1" />
        </Button>
      </div>
    </MobileLayout>
  );
}
