"use client";

import React from "react";
import { NavTab } from "@/types";
import { Home, Swords, Shield, Trophy, User } from "lucide-react";
import { triggerTelegramHaptic } from "@/lib/telegram";
import { Avatar } from "./TrainerUI";

interface NavigationProps {
  photo?: string;
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
}

export const Navigation: React.FC<NavigationProps> = ({ activeTab, onTabChange, photo }) => {
  const tabs: { id: NavTab; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "battle", label: "Battle", icon: Swords },
    { id: "guild", label: "Guild", icon: Shield },
    { id: "leaderboard", label: "Ranks", icon: Trophy },
    { id: "profile", label: "Profile", icon: User },
  ];

  const bar=React.useRef<HTMLElement>(null);
  React.useLayoutEffect(()=>{
    const nav=bar.current;
    if(!nav)return;
    const active=nav.querySelector<HTMLElement>('[aria-current="page"]');
    if(!active){nav.style.removeProperty("--track-width");return;}
    const measure=()=>{
      nav.style.setProperty("--track-left",active.offsetLeft+"px");
      nav.style.setProperty("--track-width",active.offsetWidth+"px");
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(nav);
    for(const item of nav.querySelectorAll("button"))observer.observe(item);
    return ()=>observer.disconnect();
  },[activeTab]);

  const handleSelect = (tab: NavTab) => {
    triggerTelegramHaptic("light");
    onTabChange(tab);
  };

  return (
    <div className="trainer-nav">
      <nav ref={bar} className="tab-bar" aria-label="Main">
        <i className="tab-glider" aria-hidden="true"/>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;

          return (
            <button
              key={tab.id}
              data-sound="slide"
              onClick={() => handleSelect(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className="tab-item"
            >
              {tab.id === "profile" && photo
                ? <Avatar name="Profile" src={photo} />
                : <Icon className="h-5 w-5" aria-hidden="true" />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
