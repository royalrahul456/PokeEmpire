"use client";

import React from "react";
import { NavTab } from "@/types";
import { Home, Swords, Shield, Trophy, User } from "lucide-react";
import { triggerTelegramHaptic } from "@/lib/telegram";

interface NavigationProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
}

export const Navigation: React.FC<NavigationProps> = ({ activeTab, onTabChange }) => {
  const tabs: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "battle", label: "Battle", icon: Swords },
    { id: "guild", label: "Guild", icon: Shield },
    { id: "leaderboard", label: "Ranks", icon: Trophy },
    { id: "profile", label: "Profile", icon: User },
  ];

  const handleSelect = (tab: NavTab) => {
    triggerTelegramHaptic("light");
    onTabChange(tab);
  };

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 mx-auto max-w-md">
      <nav className="tab-bar flex" aria-label="Main">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;

          return (
            <button
              key={tab.id}
              onClick={() => handleSelect(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className="tab-item"
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
