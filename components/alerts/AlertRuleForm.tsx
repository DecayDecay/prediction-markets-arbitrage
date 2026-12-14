"use client";

import { useState } from "react";
import { Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";

export function AlertRuleForm() {
  const [formData, setFormData] = useState({
    name: "",
    enabled: true,
    keywords: "",
    minPrice: 0,
    maxPrice: 100,
    minVolume: 10000,
    priceChangeThreshold: 5,
    telegramChatId: "",
    email: "",
    inApp: true,
    platforms: "polymarket,opinion",
    checkInterval: 10,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/alerts/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      if (response.ok) {
        // Сброс формы
        setFormData({
          name: "",
          enabled: true,
          keywords: "",
          minPrice: 0,
          maxPrice: 100,
          minVolume: 10000,
          priceChangeThreshold: 5,
          telegramChatId: "",
          email: "",
          inApp: true,
          platforms: "polymarket,opinion",
          checkInterval: 10,
        });
        alert("Правило создано успешно!");
        // Обновить список правил
        window.dispatchEvent(new Event("alertRulesUpdated"));
      } else {
        const error = await response.json();
        alert(`Ошибка: ${error.message || "Не удалось создать правило"}`);
      }
    } catch (error) {
      console.error("Ошибка создания правила:", error);
      alert("Ошибка при создании правила");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="bg-gray-900 border-gray-800">
      <CardHeader>
        <CardTitle>Создать правило</CardTitle>
        <CardDescription>Настройте фильтры для отслеживания событий</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Название */}
          <div>
            <Label htmlFor="name">Название правила</Label>
            <Input
              id="name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Например: Крипто события"
              required
              className="bg-gray-800 border-gray-700"
            />
          </div>

          {/* Ключевые слова */}
          <div>
            <Label htmlFor="keywords">Ключевые слова (через запятую)</Label>
            <Input
              id="keywords"
              value={formData.keywords}
              onChange={(e) => setFormData({ ...formData, keywords: e.target.value })}
              placeholder="bitcoin, ethereum, crypto"
              className="bg-gray-800 border-gray-700"
            />
          </div>

          {/* Цена Yes */}
          <div>
            <Label>Цена Yes: {formData.minPrice}% - {formData.maxPrice}%</Label>
            <div className="space-y-2">
              <Slider
                value={[formData.minPrice, formData.maxPrice]}
                onValueChange={([min, max]) =>
                  setFormData({ ...formData, minPrice: min, maxPrice: max })
                }
                min={0}
                max={100}
                step={1}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-gray-400">
                <span>0%</span>
                <span>100%</span>
              </div>
            </div>
          </div>

          {/* Минимальный объем */}
          <div>
            <Label htmlFor="minVolume">Минимальный объем (USD)</Label>
            <Input
              id="minVolume"
              type="number"
              value={formData.minVolume}
              onChange={(e) =>
                setFormData({ ...formData, minVolume: parseFloat(e.target.value) || 0 })
              }
              className="bg-gray-800 border-gray-700"
            />
          </div>

          {/* Порог изменения цены */}
          <div>
            <Label>Порог изменения цены: {formData.priceChangeThreshold}%</Label>
            <Slider
              value={[formData.priceChangeThreshold]}
              onValueChange={([value]) =>
                setFormData({ ...formData, priceChangeThreshold: value })
              }
              min={1}
              max={50}
              step={1}
              className="w-full"
            />
          </div>

          {/* Платформы */}
          <div>
            <Label htmlFor="platforms">Платформы</Label>
            <Input
              id="platforms"
              value={formData.platforms}
              onChange={(e) => setFormData({ ...formData, platforms: e.target.value })}
              placeholder="polymarket,opinion"
              className="bg-gray-800 border-gray-700"
            />
          </div>

          {/* Интервал проверки */}
          <div>
            <Label htmlFor="checkInterval">Интервал проверки (секунды)</Label>
            <Input
              id="checkInterval"
              type="number"
              value={formData.checkInterval}
              onChange={(e) =>
                setFormData({ ...formData, checkInterval: parseInt(e.target.value) || 10 })
              }
              min={5}
              max={60}
              className="bg-gray-800 border-gray-700"
            />
          </div>

          {/* Уведомления */}
          <div className="space-y-4 border-t border-gray-700 pt-4">
            <h3 className="font-medium">Уведомления</h3>

            <div className="flex items-center justify-between">
              <Label htmlFor="inApp">In-app уведомления</Label>
              <Switch
                id="inApp"
                checked={formData.inApp}
                onCheckedChange={(checked) => setFormData({ ...formData, inApp: checked })}
              />
            </div>

            <div>
              <Label htmlFor="telegramChatId">Telegram Chat ID</Label>
              <Input
                id="telegramChatId"
                value={formData.telegramChatId}
                onChange={(e) => setFormData({ ...formData, telegramChatId: e.target.value })}
                placeholder="123456789"
                className="bg-gray-800 border-gray-700"
              />
            </div>

            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="user@example.com"
                className="bg-gray-800 border-gray-700"
              />
            </div>
          </div>

          {/* Кнопки */}
          <div className="flex gap-2">
            <Button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 bg-blue-600 hover:bg-blue-700"
            >
              <Save className="w-4 h-4 mr-2" />
              Сохранить
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFormData({
                  name: "",
                  enabled: true,
                  keywords: "",
                  minPrice: 0,
                  maxPrice: 100,
                  minVolume: 10000,
                  priceChangeThreshold: 5,
                  telegramChatId: "",
                  email: "",
                  inApp: true,
                  platforms: "polymarket,opinion",
                  checkInterval: 10,
                });
              }}
              className="bg-gray-800 border-gray-700"
            >
              <X className="w-4 h-4 mr-2" />
              Отмена
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}


