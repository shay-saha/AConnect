"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import localFont from "next/font/local";
import nextjsIcon from "@/static/nextjs-icon.svg";
import {
  Users,
  RefreshCw,
  Layers,
  Shield,
  BarChart3,
  Settings,
  GraduationCap,
  ArrowRight,
  CheckCircle2,
  Menu,
  X,
} from "lucide-react";

const futuraLight = localFont({ src: "./fonts/Futura Light.otf" });

const techStackLogos = [
  { name: "Appwrite", src: "/appwrite.svg", width: 36, height: 36 },
  { name: "React", src: "/react.svg", width: 40, height: 40 },
  { name: "Next.js", src: nextjsIcon, width: 40, height: 40, invertOnDark: true },
  { name: "React Native", src: "/react-native.svg", width: 40, height: 40 },
  { name: "Expo", src: "/expo-seeklogo.svg", width: 96, height: 28, wordmark: true, invertOnDark: true },
];

/**
 * Determine whether the page has scrolled far enough to switch
 * the navigation into its compact, blurred state.
 */
function hasScrolledPastNavbarThreshold() {
  return window.scrollY > 20;
}

/**
 * Render the product landing page for AlumniConnect with its
 * navigation, feature storytelling, and call-to-action sections.
 */
export default function Home() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    /**
     * Update the navbar style in response to the current scroll position.
     */
    const handleScroll = () => {
      setScrolled(hasScrolledPastNavbarThreshold());
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300 selection:bg-[#01294D] selection:text-white overflow-x-hidden">
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-[#01294D]/20 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-[#00558F]/10 blur-[120px]" />
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20 brightness-100 contrast-150 mix-blend-overlay"></div>
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>
      </div>

      <nav
        className={`fixed top-0 w-full z-50 transition-all duration-300 ${
          scrolled
            ? "bg-[#000814]/80 backdrop-blur-md border-b border-white/5"
            : "bg-transparent"
        }`}
      >
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-20 h-20 relative flex items-center justify-center">
              <Image
                src="/university-of-glasgow-crest-vector.png"
                alt="Logo"
                fill
                className="object-contain opacity-90 hover:opacity-100 transition-opacity"
              />
            </div>
            <span className="text-white font-bold text-lg tracking-tight">
              Alumni<span className="text-[#3b8fd9]">Connect</span>
            </span>
          </div>

          <div className="hidden md:flex items-center gap-8 text-sm font-medium">
            <Link
              href="#features"
              className="hover:text-white transition-colors"
            >
              Features
            </Link>
            <Link
              href="#how-it-works"
              className="hover:text-white transition-colors"
            >
              How it Works
            </Link>
            <Link href="#value" className="hover:text-white transition-colors">
              Value
            </Link>
            <Link 
              href="/docs"
              className="bg-white/5 hover:bg-white/10 border border-white/10 text-white px-4 py-2 rounded-lg transition-all"
            >
              Docs
            </Link>
            <Link
              href="/login"
              className="bg-[#01294D] hover:bg-[#013561] text-white px-5 py-2 rounded-lg shadow-[0_0_15px_rgba(1,41,77,0.5)] transition-all hover:shadow-[0_0_25px_rgba(1,41,77,0.6)]"
            >
              Admin Login
            </Link>
            <a href="https://sh34-betapack.appwrite.network/" target="_blank" rel="noopener noreferrer" className="bg-white/10 hover:bg-white/20 text-white px-5 py-2 rounded-lg border border-white/10 transition-all hover:scale-105 active:scale-95">
              Get the App
            </a>
          </div>

          <button
            className="md:hidden text-white"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
          >
            {isMenuOpen ? <X /> : <Menu />}
          </button>
        </div>

        {isMenuOpen && (
          <div className="md:hidden absolute top-20 left-0 w-full bg-[#000814] border-b border-white/10 p-6 flex flex-col gap-4 z-40">
            <Link
              href="#features"
              className="text-lg font-medium text-white"
              onClick={() => setIsMenuOpen(false)}
            >
              Features
            </Link>
            <Link
              href="#how-it-works"
              className="text-lg font-medium text-white"
              onClick={() => setIsMenuOpen(false)}
            >
              How it Works
            </Link>
            <Link
              href="#value"
              className="text-lg font-medium text-white"
              onClick={() => setIsMenuOpen(false)}
            >
              Value
            </Link>
            <Link
              href="/login"
              className="bg-[#01294D] text-white py-3 rounded-lg w-full font-medium text-center"
              onClick={() => setIsMenuOpen(false)}
            >
              Admin Login
            </Link>
          </div>
        )}
      </nav>

      <section className="relative z-10 pt-24 pb-20 lg:pt-32 lg:pb-32 px-6">
        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-16 items-center">
          <div className="space-y-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#01294D]/30 border border-[#01294D]/50 text-[#5EB3F8] text-xs font-semibold tracking-wide uppercase">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#5EB3F8] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#5EB3F8]"></span>
              </span>
              Admin Portal V1.0 Live
            </div>

            <h1 className="text-5xl lg:text-7xl font-bold text-white leading-[1.1] tracking-tight">
              Scale your <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-white to-[#5EB3F8]">
                Alumni Network
              </span>
            </h1>

            <p className="text-lg text-slate-400 max-w-xl leading-relaxed">
              University alumni networks are often static and underused. We turn
              them into dynamic, rotating mentorship circles. Minimal admin
              effort, maximum community engagement.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 pt-4">
              <Link
                href="/login"
                className="bg-[#01294D] hover:bg-[#023e73] text-white px-8 py-4 rounded-xl font-semibold shadow-[0_0_20px_rgba(1,41,77,0.4)] transition-all flex items-center justify-center gap-2 group"
              >
                Access Admin Panel
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
              <a href="https://sh34-betapack.appwrite.network/" target="_blank" rel="noopener noreferrer" className="group relative px-8 py-4 rounded-xl font-semibold text-white transition-all duration-300 hover:scale-105 active:scale-95 flex items-center justify-center gap-3 bg-white/10 hover:bg-white/20 border border-white/10 hover:border-white/30 backdrop-blur-sm shadow-[0_0_20px_rgba(255,255,255,0.1)] hover:shadow-[0_0_30px_rgba(255,255,255,0.2)]">
                <span>Get the App</span>
                <div className="h-4 w-px bg-white/30 mx-1" />
                <div className="flex items-center gap-3">
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.68-.83 1.14-1.99.94-3.14-1.03.06-2.27.69-2.98 1.53-.61.74-1.17 1.96-.97 3.13 1.14.09 2.33-.69 3.01-1.52z" />
                  </svg>
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path d="M3,20.5V3.5C3,2.91 3.34,2.39 3.84,2.15L13.69,12L3.84,21.85C3.34,21.6 3,21.09 3,20.5M16.81,15.12L6.05,21.34L14.54,12.85L16.81,15.12M20.3,4.25L17.41,7.13L15.39,9.15L14.54,11.15L6.05,2.66L20.3,10.89C20.7,11.13 21,11.54 21,12C21,12.46 20.7,12.87 20.3,13.11L16.81,15.12L20.3,4.25Z" />
                  </svg>
                </div>
              </a>
            </div>

            <div className="pt-8 flex items-center gap-6 text-sm text-slate-500">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#01294D]" /> Auto-Shuffling
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#01294D]" /> Smart Matching
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#01294D]" /> Analytics Ready
              </span>
            </div>
          </div>

          <div className="relative group perspective-1000">
            <div className="absolute -inset-1 bg-gradient-to-r from-[#01294D] to-[#00558F] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-1000"></div>

            <div className="relative bg-[#050C19] border border-white/10 rounded-2xl shadow-2xl overflow-hidden transform transition-transform duration-500 hover:scale-[1.01] hover:rotate-1">
              <div className="bg-[#02060D] px-4 py-3 border-b border-white/5 flex items-center gap-3">
                <div className="flex gap-1.5">
                  <div className="w-3 h-3 rounded-full bg-red-500/20 border border-red-500/50"></div>
                  <div className="w-3 h-3 rounded-full bg-yellow-500/20 border border-yellow-500/50"></div>
                  <div className="w-3 h-3 rounded-full bg-green-500/20 border border-green-500/50"></div>
                </div>
                <div className="px-3 py-1 bg-white/5 rounded-md text-[10px] text-slate-500 font-mono flex-1 text-center">
                  admin.gla.ac.uk/dashboard/shuffling-logic
                </div>
              </div>

              <div className="p-6 space-y-6">
                <div className="flex justify-between items-center pb-4 border-b border-white/5">
                  <div>
                    <h3 className="text-white font-semibold text-lg">
                      Group Configuration
                    </h3>
                    <p className="text-slate-500 text-xs">
                      Configure rotation intervals and matching strictness
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 bg-green-500 rounded-full animate-pulse"></span>
                    <span className="text-green-500 text-xs font-mono">
                      SYSTEM ACTIVE
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2 bg-[#0A1322] border border-white/5 p-4 rounded-xl">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-slate-400 text-xs font-mono uppercase">
                        Shuffle Interval
                      </span>
                      <span className="text-[#5EB3F8] text-xs bg-[#5EB3F8]/10 px-2 py-0.5 rounded">
                        7 Days
                      </span>
                    </div>
                    <div className="relative h-2 bg-slate-800 rounded-full mb-2">
                      <div className="absolute left-0 top-0 h-full w-[30%] bg-[#01294D] rounded-full"></div>
                      <div className="absolute left-[30%] top-1/2 -translate-y-1/2 w-4 h-4 bg-white rounded-full shadow-lg border-2 border-[#01294D] cursor-pointer"></div>
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-600 font-mono">
                      <span>1 Day</span>
                      <span>30 Days</span>
                    </div>
                  </div>

                  <div className="bg-[#0A1322] border border-white/5 p-4 rounded-xl">
                    <span className="text-slate-400 text-xs font-mono uppercase block mb-3">
                      Matching Logic
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <div className="px-2 py-1 bg-[#01294D]/40 border border-[#01294D] rounded text-[10px] text-[#5EB3F8]">
                        Year 3
                      </div>
                      <div className="px-2 py-1 bg-[#01294D]/40 border border-[#01294D] rounded text-[10px] text-[#5EB3F8]">
                        Science
                      </div>
                      <div className="px-2 py-1 bg-white/5 border border-white/10 rounded text-[10px] text-slate-500">
                        Alumni
                      </div>
                    </div>
                  </div>

                  <div className="bg-[#0A1322] border border-white/5 p-4 rounded-xl flex flex-col justify-center items-center relative overflow-hidden">
                    <div className="absolute inset-0 bg-[#01294D]/10 blur-xl"></div>
                    <span className="relative text-3xl font-bold text-white">
                      84%
                    </span>
                    <span className="relative text-[10px] text-slate-400">
                      Match Rate
                    </span>
                  </div>
                </div>

                <div className="bg-black/40 rounded-lg p-4 font-mono text-[10px] leading-relaxed border border-white/5">
                  <div className="flex gap-2 text-slate-500 border-b border-white/5 pb-2 mb-2">
                    <span>Terminal</span>
                    <span className="text-[#01294D]">Logs</span>
                  </div>
                  <p className="text-slate-400">
                    <span className="text-green-400">➜</span> Initiating shuffle
                    sequence...
                  </p>
                  <p className="text-slate-400">
                    <span className="text-blue-400">ℹ</span> Found 124 eligible
                    students for Cycle 4
                  </p>
                  <p className="text-slate-400">
                    <span className="text-blue-400">ℹ</span> Generating groups
                    [size: 6]
                  </p>
                  <p className="text-slate-300">
                    <span className="text-green-400">✓</span>{" "}
                    <span className="text-yellow-200">21 Groups created</span>{" "}
                    successfully.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="border-y border-white/5 bg-[#000814]/50 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-6 py-10">
          <p className="text-center text-slate-500 text-sm mb-6">
            Empowering mentorship at scale
          </p>
          <div className="flex flex-wrap justify-center items-center gap-x-10 gap-y-6 opacity-65 grayscale hover:grayscale-0 transition-all duration-500">
            <div className="inline-flex items-center gap-3">
              <Image
                src="/Uofg_icon1.png"
                alt="University of Glasgow logo"
                width={146}
                height={42}
                className="h-9 w-auto object-contain"
              />
            </div>
            {techStackLogos.map((logo) => (
              <div
                key={logo.name}
                className="inline-flex items-center gap-3"
              >
                <Image
                  src={logo.src}
                  alt={`${logo.name} logo`}
                  width={logo.width}
                  height={logo.height}
                  className={
                    logo.wordmark
                      ? `h-6 w-auto object-contain ${logo.invertOnDark ? "invert" : ""}`
                      : `h-9 w-9 object-contain ${logo.invertOnDark ? "invert" : ""}`
                  }
                />
                {!logo.wordmark && (
                  <span className="text-base font-medium text-slate-300">{logo.name}</span>
                )}
              </div>
            ))}
            <div className="inline-flex items-center gap-3">
              <Image
                src="/bond_icon.png"
                alt="Bond App logo"
                width={36}
                height={36}
                className="h-9 w-9 object-contain"
              />
              <span className={`${futuraLight.className} text-base font-medium text-slate-300`}>
                Bondapp.co.uk
              </span>
            </div>
          </div>
        </div>
      </div>

      <section id="features" className="py-24 px-6 relative">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl lg:text-4xl font-bold text-white mb-4">
              Why we built this
            </h2>
            <p className="text-slate-400 max-w-2xl mx-auto">
              Traditional alumni networks are static. We make them dynamic.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            <div className="bg-[#050C19] p-8 rounded-2xl border border-white/5 hover:border-[#01294D]/50 transition-colors group">
              <div className="w-12 h-12 bg-[#01294D]/20 rounded-lg flex items-center justify-center mb-6 group-hover:bg-[#01294D] transition-colors">
                <Users className="text-[#5EB3F8] group-hover:text-white transition-colors" />
              </div>
              <h3 className="text-xl font-semibold text-white mb-3">
                The Problem
              </h3>
              <p className="text-slate-400 leading-relaxed text-sm">
                Students rarely know which alumni to reach out to. Mentorship
                programs don&apos;t scale well, and alumni find it hard to stay
                involved due to time constraints.
              </p>
            </div>

            <div className="bg-[#050C19] p-8 rounded-2xl border border-white/5 hover:border-[#01294D]/50 transition-colors group relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-b from-[#01294D]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <div className="relative z-10">
                <div className="w-12 h-12 bg-[#01294D]/20 rounded-lg flex items-center justify-center mb-6 group-hover:bg-[#01294D] transition-colors">
                  <RefreshCw className="text-[#5EB3F8] group-hover:text-white transition-colors" />
                </div>
                <h3 className="text-xl font-semibold text-white mb-3">
                  The Rotation
                </h3>
                <p className="text-slate-400 leading-relaxed text-sm">
                  Every few weeks, groups reshuffle. This ensures students
                  interact with multiple mentors and perspectives, creating a
                  continuous, lightweight experience.
                </p>
              </div>
            </div>

            <div className="bg-[#050C19] p-8 rounded-2xl border border-white/5 hover:border-[#01294D]/50 transition-colors group">
              <div className="w-12 h-12 bg-[#01294D]/20 rounded-lg flex items-center justify-center mb-6 group-hover:bg-[#01294D] transition-colors">
                <Layers className="text-[#5EB3F8] group-hover:text-white transition-colors" />
              </div>
              <h3 className="text-xl font-semibold text-white mb-3">
                Smart Matching
              </h3>
              <p className="text-slate-400 leading-relaxed text-sm">
                Our algorithm creates groups based on shared interests or
                industries (e.g., Tech, Startups) and ensures a diverse mix of
                peers and mentors.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        id="how-it-works"
        className="py-24 px-6 bg-[#020912] border-y border-white/5 relative overflow-hidden"
      >
        <div className="absolute inset-0 bg-[linear-gradient(45deg,#01294D_1px,transparent_1px)] bg-[size:40px_40px] opacity-[0.03]"></div>

        <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-20 items-center relative z-10">
          <div className="order-2 lg:order-1 relative">
            <div className="bg-[#050C19] rounded-xl border border-white/10 p-2 shadow-2xl">
              <div className="bg-[#000814] rounded-lg p-6 space-y-8">
                <div className="flex justify-between items-center border-b border-white/5 pb-4">
                  <h4 className="text-white font-medium flex items-center gap-2">
                    <Settings className="w-4 h-4 text-[#01294D]" />
                    Shuffling Configuration
                  </h4>
                  <div className="bg-[#01294D]/20 text-[#5EB3F8] text-[10px] px-2 py-1 rounded border border-[#01294D]/30">
                    Adaptive Mode
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>Algorithm Strictness</span>
                      <span>Recommended</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-full relative">
                      <div className="absolute left-0 top-0 h-full w-[65%] bg-[#01294D] rounded-full"></div>
                      <div className="absolute left-[65%] top-1/2 -translate-y-1/2 w-3 h-3 bg-white rounded-full shadow cursor-pointer"></div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs text-slate-400 uppercase tracking-wider font-semibold">
                      Priority Tags
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <div className="px-3 py-1.5 bg-[#01294D] text-white text-xs rounded-md shadow-lg border border-white/10 flex items-center gap-2">
                        Year 3{" "}
                        <span className="opacity-50 hover:opacity-100 cursor-pointer">
                          ×
                        </span>
                      </div>
                      <div className="px-3 py-1.5 bg-[#01294D] text-white text-xs rounded-md shadow-lg border border-white/10 flex items-center gap-2">
                        Computing Science{" "}
                        <span className="opacity-50 hover:opacity-100 cursor-pointer">
                          ×
                        </span>
                      </div>
                      <div className="px-3 py-1.5 border border-dashed border-slate-600 text-slate-500 text-xs rounded-md hover:border-slate-400 hover:text-slate-300 cursor-pointer transition-colors">
                        + Add Tag
                      </div>
                    </div>
                  </div>

                  <div className="bg-[#0A1322] rounded border border-white/5 p-4 relative overflow-hidden">
                    <span className="text-[10px] text-slate-500 uppercase mb-2 block">
                      Fallback Logic
                    </span>
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                      Exact Match: Year 3 + SOCS
                    </div>
                    <div className="h-4 w-[1px] bg-slate-700 ml-1 my-1"></div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <div className="w-2 h-2 bg-slate-600 rounded-full"></div>
                      Ripple 1: Year 3 + Science
                    </div>
                  </div>
                </div>

                <button className="w-full bg-[#01294D] hover:bg-[#023e73] text-white py-3 rounded-lg font-medium text-sm transition-colors shadow-lg">
                  Save & Shuffle Groups
                </button>
              </div>
            </div>
          </div>

          <div className="order-1 lg:order-2 space-y-6">
            <h2 className="text-3xl lg:text-4xl font-bold text-white">
              Intelligent Grouping.
              <br />
              <span className="text-[#01294D]">Zero Headaches.</span>
            </h2>
            <p className="text-slate-400 text-lg leading-relaxed">
              Our admin portal lets you
              control exactly how students and alumni are matched. Not just filters, but recipes you can configure at the tip of your finger.
            </p>

            <div className="space-y-4">
              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-full bg-[#01294D]/10 flex-shrink-0 flex items-center justify-center border border-[#01294D]/20">
                  <Settings className="w-5 h-5 text-[#5EB3F8]" />
                </div>
                <div>
                  <h4 className="text-white font-semibold">
                    Configurable Parameters
                  </h4>
                  <p className="text-slate-400 text-sm mt-1">
                    Adjust group sizes (4-8 people) and rotation intervals
                    (e.g., every 2 weeks) with simple sliders.
                  </p>
                </div>
              </div>

              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-full bg-[#01294D]/10 flex-shrink-0 flex items-center justify-center border border-[#01294D]/20">
                  <Shield className="w-5 h-5 text-[#5EB3F8]" />
                </div>
                <div>
                  <h4 className="text-white font-semibold">The Ripple Effect</h4>
                  <p className="text-slate-400 text-sm mt-1">
                    Our intelligent fallback system ensures no student is left
                    behind. If an exact match isn&apos;t found, the system ripples
                    out to finding the next best compatibility.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="value" className="py-24 px-6">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl font-bold text-white">Value for Everyone</h2>
            <p className="text-slate-400 mt-2">
              Connecting the entire university ecosystem.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="p-6 rounded-xl bg-gradient-to-br from-[#050C19] to-[#01294D]/20 border border-white/5">
              <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center mb-4">
                <GraduationCap className="text-white w-5 h-5" />
              </div>
              <h4 className="text-lg font-semibold text-white mb-2">
                For The University
              </h4>
              <p className="text-sm text-slate-400">
                Stronger alumni engagement and better student outcomes with
                minimal administrative work.
              </p>
            </div>

            <div className="p-6 rounded-xl bg-gradient-to-br from-[#050C19] to-[#01294D]/20 border border-white/5">
              <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center mb-4">
                <Users className="text-white w-5 h-5" />
              </div>
              <h4 className="text-lg font-semibold text-white mb-2">
                For Alumni
              </h4>
              <p className="text-sm text-slate-400">
                An easy way to give back, grow their professional network, and
                discover new talent.
              </p>
            </div>

            <div className="p-6 rounded-xl bg-gradient-to-br from-[#050C19] to-[#01294D]/20 border border-white/5">
              <div className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center mb-4">
                <BarChart3 className="text-white w-5 h-5" />
              </div>
              <h4 className="text-lg font-semibold text-white mb-2">
                For Students
              </h4>
              <p className="text-sm text-slate-400">
                Real mentorship and access to opportunities beyond cold LinkedIn
                messages.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#02060D] border-t border-white/5 pt-20 pb-10 px-6">
        <div className="max-w-4xl mx-auto text-center space-y-8">
          <h2 className="text-4xl font-bold text-white">
            Ready to activate your network?
          </h2>
          <p className="text-slate-400 text-lg">
            Join the platform that creates momentum and opportunity within the
            alumni network.
          </p>

          <div className="flex justify-center gap-4">
            <Link
              href="/login"
              className="bg-[#01294D] hover:bg-[#023e73] text-white px-8 py-3 rounded-xl font-semibold transition-all shadow-[0_0_20px_rgba(1,41,77,0.4)]"
            >
              Login to Admin Portal
            </Link>
          </div>
        </div>
      </section>

      <footer className="relative overflow-hidden rounded-3xl mx-4 md:mx-8 lg:mx-16 mb-6 md:mb-8 lg:mb-12">
        <div className="absolute inset-0 flex">
          <div className="flex-1 bg-[#000814]" />
          <div className="w-16 md:w-24 bg-gradient-to-r from-[#000814] to-[#011628]" />
          <div className="w-16 md:w-24 bg-[#011628]" />
          <div className="w-16 md:w-24 bg-gradient-to-r from-[#011628] to-[#01294D]" />
          <div className="w-20 md:w-32 bg-[#01294D]" />
          <div className="w-16 md:w-24 bg-gradient-to-r from-[#01294D] to-[#023e73]" />
          <div className="w-20 md:w-32 bg-[#023e73]" />
          <div className="w-16 md:w-24 bg-gradient-to-r from-[#023e73] to-[#00558F]" />
          <div className="w-24 md:w-40 bg-[#00558F]" />
          <div className="w-16 md:w-24 bg-gradient-to-r from-[#00558F] to-[#3b8fd9]" />
          <div className="flex-1 bg-[#3b8fd9]" />
        </div>

        <div className="relative z-10 px-6 md:px-12 lg:px-20 py-12 md:py-16">
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col lg:flex-row justify-between gap-12">
              <div className="lg:w-2/5 space-y-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 relative flex items-center justify-center">
                    <Image
                      src="/university-of-glasgow-crest-vector.png"
                      alt="Logo"
                      fill
                      className="object-contain"
                    />
                  </div>
                  <span className="text-white font-bold text-xl tracking-tight">
                    Alumni<span className="text-[#5EB3F8]">Connect</span>
                  </span>
                </div>
                <p className="text-slate-300 text-sm leading-relaxed max-w-sm">
                  AlumniConnect helps universities build stronger alumni networks
                  with our all-in-one mentorship platform. Trusted by the
                  University of Glasgow and growing.
                </p>

                <div className="flex items-center gap-4 pt-2">
                  <Link
                    href="https://www.linkedin.com/company/bondcommunity/?viewAsMember=true"
                    className="w-10 h-10 rounded-full bg-[#000814] flex items-center justify-center hover:bg-[#01294D] transition-colors"
                  >
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
                    </svg>
                  </Link>
                  <Link
                    href="https://www.facebook.com/profile.php?id=100091655843248"
                    className="w-10 h-10 rounded-full bg-[#000814] flex items-center justify-center hover:bg-[#01294D] transition-colors"
                  >
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                  </Link>
                  <Link
                    href="https://www.instagram.com/thebondcommunity/"
                    className="w-10 h-10 rounded-full bg-[#000814] flex items-center justify-center hover:bg-[#01294D] transition-colors"
                  >
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                    </svg>
                  </Link>
                  <Link
                    href="https://twitter.com/BondCommunity_"
                    className="w-10 h-10 rounded-full bg-[#000814] flex items-center justify-center hover:bg-[#01294D] transition-colors"
                  >
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                    </svg>
                  </Link>
                  <Link
                    href="https://www.tiktok.com/@thebondcommunity"
                    className="w-10 h-10 rounded-full bg-[#000814] flex items-center justify-center hover:bg-[#01294D] transition-colors"
                  >
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
                    </svg>
                  </Link>
                </div>
              </div>

              <div className="lg:w-1/2 flex flex-wrap gap-12 md:gap-16 lg:justify-end">
                <div className="space-y-4">
                  <h4 className="text-white font-semibold text-sm">Product</h4>
                  <ul className="space-y-3">
                    <li>
                      <Link href="#features" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Features
                      </Link>
                    </li>
                    <li>
                      <Link href="#how-it-works" className="text-slate-300 text-sm hover:text-white transition-colors">
                        How it Works
                      </Link>
                    </li>
                    <li>
                      <Link href="#value" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Value
                      </Link>
                    </li>
                    <li>
                      <Link href="/login" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Admin Portal
                      </Link>
                    </li>
                  </ul>
                </div>

                <div className="space-y-4">
                  <h4 className="text-white font-semibold text-sm">Resources</h4>
                  <ul className="space-y-3">
                    <li>
                      <Link href="/privacy-policy" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Privacy Policy
                      </Link>
                    </li>
                    <li>
                      <Link href="/terms-of-service" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Terms of Service
                      </Link>
                    </li>
                    <li>
                      <Link href="#" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Help Center
                      </Link>
                    </li>
                    <li>
                      <Link href="#" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Contact Support
                      </Link>
                    </li>
                    <li>
                      <Link href="/operator/login" className="text-slate-400 text-xs hover:text-white transition-colors">
                        Operator login
                      </Link>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </footer>

      <div className="pb-6 md:pb-8 lg:pb-12">
        <p className="text-center text-slate-500 text-sm">
          © {new Date().getFullYear()} AlumniConnect. All rights reserved.
        </p>
        <p className="mt-2 text-center text-xs text-slate-600">
          Platform operator?{" "}
          <Link href="/operator/login" className="text-[#5EB3F8] hover:text-white transition-colors">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
