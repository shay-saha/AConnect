"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Loader2, ArrowLeft, Lock, Mail } from "lucide-react";
import { login, checkAdmin, logout } from "@/lib/auth";
import { notify } from "@/lib/notify";

const NON_ADMIN_BLOCK_MESSAGE =
  "This account is not an admin account. Please use the member app/mobile web.";

/**
 * Detect Appwrite errors caused by trying to create a session when one
 * is already active in the browser.
 */
const isSessionAlreadyActiveError = (error) => {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("session") && message.includes("active");
};

/**
 * Render the animated neural-style canvas background used on the
 * admin login screen.
 */
const NeuralNetworkBackground = () => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationFrameId;
    let nodes = [];

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      initNodes();
    };

    const initNodes = () => {
      nodes = [];
      const nodeCount = Math.floor((canvas.width * canvas.height) / 15000);
      for (let i = 0; i < nodeCount; i++) {
        nodes.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          vx: (Math.random() - 0.5) * 0.5,
          vy: (Math.random() - 0.5) * 0.5,
          radius: Math.random() * 2 + 1,
        });
      }
    };

    const drawNetwork = () => {
      ctx.fillStyle = "#000814";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const distance = Math.sqrt(dx * dx + dy * dy);

          if (distance < 150) {
            const opacity = (1 - distance / 150) * 0.5;
            ctx.beginPath();
            ctx.strokeStyle = `rgba(94, 179, 248, ${opacity})`;
            ctx.lineWidth = 0.5;
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.stroke();
          }
        }
      }

      nodes.forEach((node) => {
        ctx.beginPath();
        const gradient = ctx.createRadialGradient(
          node.x, node.y, 0,
          node.x, node.y, node.radius * 2
        );
        gradient.addColorStop(0, "rgba(94, 179, 248, 0.8)");
        gradient.addColorStop(1, "rgba(1, 41, 77, 0)");
        ctx.fillStyle = gradient;
        ctx.arc(node.x, node.y, node.radius * 2, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.fillStyle = "rgba(94, 179, 248, 0.9)";
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fill();
      });

      nodes.forEach((node) => {
        node.x += node.vx;
        node.y += node.vy;

        if (node.x < 0 || node.x > canvas.width) node.vx *= -1;
        if (node.y < 0 || node.y > canvas.height) node.vy *= -1;
      });

      animationFrameId = requestAnimationFrame(drawNetwork);
    };

    resize();
    window.addEventListener("resize", resize);
    drawNetwork();

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-0"
      style={{ background: "#000814" }}
    />
  );
};

/**
 * Render the admin login page and handle access checks, session
 * replacement, and redirecting authorized admins to the dashboard.
 */
const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const router = useRouter();

  /**
   * Clear the current Appwrite session before retrying login when a
   * conflicting or non-admin session is already active.
   */
  const clearCurrentSession = async () => {
    try {
      await logout();
    } catch (error) {
      console.warn("Failed to clear current session after access check", error);
    }
  };

  useEffect(() => {
    /**
     * Redirect away from the login page when an authenticated admin
     * session already exists.
     */
    (async () => {
      try {
        const result = await checkAdmin();
        if (result.isAuthenticated && result.isAdmin) {
          router.replace("/admin");
        }
      } catch (err) {
        console.warn("Admin pre-check failed on login page", err);
      }
    })();
  }, [router]);

  /**
   * Submit admin credentials, recover from stale active sessions, and
   * allow access only when the resolved session belongs to an admin.
   */
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      await login(email, password);
      const result = await checkAdmin();
      if (result.isAuthenticated && result.isAdmin) {
        router.push("/admin");
        return;
      }

      await clearCurrentSession();
      notify.error("Access denied", {
        description: NON_ADMIN_BLOCK_MESSAGE,
      });
    } catch (err) {
      console.error("Login failed", err);

      let effectiveError = err;

      if (isSessionAlreadyActiveError(err)) {
        try {
          const existingSession = await checkAdmin();
          if (existingSession.isAuthenticated && existingSession.isAdmin) {
            router.push("/admin");
            return;
          }

          await clearCurrentSession();
          await login(email, password);

          const replacedSession = await checkAdmin();
          if (replacedSession.isAuthenticated && replacedSession.isAdmin) {
            router.push("/admin");
            return;
          }

          await clearCurrentSession();
          notify.error("Access denied", {
            description: NON_ADMIN_BLOCK_MESSAGE,
          });
          return;
        } catch (replaceErr) {
          console.warn("Session replacement flow failed", replaceErr);
          effectiveError = replaceErr;
        }
      }

      try {
        const result = await checkAdmin();
        if (result.isAuthenticated && result.isAdmin) {
          router.push("/admin");
          return;
        }
        if (result.isAuthenticated && !result.isAdmin) {
          await clearCurrentSession();
          notify.error("Access denied", {
            description: NON_ADMIN_BLOCK_MESSAGE,
          });
          return;
        }
      } catch (checkErr) {
        console.warn("Secondary admin check after login error failed", checkErr);
      }

      const message =
        (effectiveError && effectiveError.message) ||
        "Invalid email or password. Please check your credentials and try again.";
      notify.error("Login failed", {
        description: message,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300 selection:bg-[#01294D] selection:text-white overflow-x-hidden flex flex-col">
      <NeuralNetworkBackground />

      <div className="fixed inset-0 z-[1] pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] rounded-full bg-[#01294D]/20 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] rounded-full bg-[#00558F]/10 blur-[120px]" />
      </div>

      <div className="fixed top-6 left-6 z-50">
        <Link
          href="/"
          className="flex items-center gap-2 text-slate-400 hover:text-white transition-colors group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          <span className="text-sm font-medium">Back to Home</span>
        </Link>
      </div>

      <main className="flex-1 flex items-center justify-center px-6 py-20 relative z-10">
        <div className="w-full max-w-md">
          <div className="relative group">
            <div className="absolute -inset-1 bg-gradient-to-r from-[#01294D] to-[#00558F] rounded-2xl blur opacity-30 group-hover:opacity-50 transition duration-1000"></div>

            <div className="relative bg-[#050C19]/90 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
              <div className="p-8 pb-0 text-center">
                <div className="flex justify-center mb-6">
                  <div className="w-16 h-16 relative">
                    <Image
                      src="/university-of-glasgow-crest-vector.png"
                      alt="Logo"
                      fill
                      className="object-contain opacity-90"
                    />
                  </div>
                </div>
                <h1 className="text-2xl font-bold text-white mb-2">
                  Admin Portal
                </h1>
                <p className="text-slate-400 text-sm">
                  Sign in to manage your alumni network
                </p>
              </div>

              <form onSubmit={handleLogin} className="p-8 space-y-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-300 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#5EB3F8]" />
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@university.edu"
                    className="w-full px-4 py-3 bg-[#0A1322] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#01294D] focus:ring-1 focus:ring-[#01294D] transition-all"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-300 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#5EB3F8]" />
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-4 py-3 bg-[#0A1322] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#01294D] focus:ring-1 focus:ring-[#01294D] transition-all"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-[#01294D] hover:bg-[#023e73] text-white py-3 rounded-lg font-semibold shadow-[0_0_20px_rgba(1,41,77,0.4)] hover:shadow-[0_0_30px_rgba(1,41,77,0.6)] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    "Sign In"
                  )}
                </button>

                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-white/10"></div>
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="px-2 bg-[#050C19] text-slate-500">
                      Secure Admin Access
                    </span>
                  </div>
                </div>

                <p className="text-center text-slate-500 text-xs">
                  This portal is for authorized administrators only.
                  <br />
                  Contact support if you need access.
                </p>
              </form>
            </div>
          </div>

          <div className="mt-8 text-center">
            <p className="text-slate-500 text-xs">
              <span className="text-[#5EB3F8]">●</span> status: good
            </p>
          </div>
        </div>
      </main>

      <div className="relative z-10 mt-auto p-4 md:p-6 lg:p-8">
        <footer className="relative rounded-3xl overflow-hidden shadow-2xl border border-white/5">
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
                  with our all-in-one mentorship platform.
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
                      <Link href="/#features" className="text-slate-300 text-sm hover:text-white transition-colors">
                        Features
                      </Link>
                    </li>
                    <li>
                      <Link href="/#how-it-works" className="text-slate-300 text-sm hover:text-white transition-colors">
                        How it Works
                      </Link>
                    </li>
                    <li>
                      <Link href="/#value" className="text-slate-300 text-sm hover:text-white transition-colors">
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
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
        </footer>
      </div>

      <div className="relative z-10 pb-6 md:pb-8 lg:pb-12">
        <p className="text-center text-slate-500 text-sm">
          © {new Date().getFullYear()} AlumniConnect. All rights reserved.
        </p>
      </div>
    </div>
  );
};

export default LoginPage;
