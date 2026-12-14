"use client";

import { Badge } from "@/components/ui/badge";
import { useEffect, useState } from "react";
import { Clock } from "lucide-react";

interface RealTimeBadgeProps {
  lastUpdate?: Date;
  updateInterval?: number; // в миллисекундах
}

export function RealTimeBadge({ lastUpdate, updateInterval = 5 * 60 * 1000 }: RealTimeBadgeProps) {
  const [timeSinceUpdate, setTimeSinceUpdate] = useState<string>("");

  useEffect(() => {
    const updateTime = () => {
      if (!lastUpdate) {
        setTimeSinceUpdate("Нет данных");
        return;
      }

      const now = new Date();
      const diff = now.getTime() - lastUpdate.getTime();
      const minutes = Math.floor(diff / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);

      if (minutes < 1) {
        setTimeSinceUpdate(`${seconds}с назад`);
      } else if (minutes < 60) {
        setTimeSinceUpdate(`${minutes}м назад`);
      } else {
        const hours = Math.floor(minutes / 60);
        setTimeSinceUpdate(`${hours}ч назад`);
      }
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);

    return () => clearInterval(interval);
  }, [lastUpdate]);

  return (
    <Badge variant="outline" className="flex items-center gap-1">
      <Clock className="h-3 w-3" />
      Обновлено: {timeSinceUpdate}
    </Badge>
  );
}


