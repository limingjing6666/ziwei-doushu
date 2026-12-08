"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ResultPage from "@/components/chart/ResultPage";
import { generateChart } from "@/lib/ziwei/algorithm";

export default function ExampleChartPage() {
  const router = useRouter();
  // Same public example as the homepage; never read or write the visitor's own birth form.
  const [chart] = useState(() => generateChart({
    year: 1990, month: 5, day: 9, hour: 4, gender: "male",
    origInput: { year: 1990, month: 5, day: 9, clockHour: 8, clockMinute: 0 },
  }));

  return <ResultPage chart={chart} isExample useTrueSolar={false} onReset={() => router.push("/chart")} />;
}
