import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./index.css";
import { startPwa } from "./lib/pwa";
import { AuthProvider } from "./lib/auth";

startPwa();
import { Layout } from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { Landing } from "./pages/Landing";
import { Signup } from "./pages/Signup";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { Matching } from "./pages/Matching";
import { Results } from "./pages/Results";
import { Matches } from "./pages/Matches";
import { Explore } from "./pages/Explore";
import { Government } from "./pages/Government";
import { GovernmentVacancy } from "./pages/GovernmentVacancy";
import { Settings } from "./pages/Settings";
import { Slip } from "./pages/Slip";
import { Apply } from "./pages/Apply";
import { Letter } from "./pages/Letter";
import { Interview } from "./pages/Interview";
import { Privacy } from "./pages/Privacy";
import { Paused } from "./pages/Paused";
import { About } from "./pages/About";
import { Blog, BlogPost } from "./pages/Blog";
import { Events } from "./pages/Events";
import { ToolsHome } from "./pages/tools/ToolsHome";
import { CvTool } from "./pages/tools/CvTool";
import { LetterTool } from "./pages/tools/LetterTool";
import { InterviewTool } from "./pages/tools/InterviewTool";
import { EmailTool } from "./pages/tools/EmailTool";
import { AdminLayout } from "./admin/AdminLayout";
import { AdminLogin } from "./admin/AdminLogin";
import { Overview } from "./admin/Overview";
import { Users } from "./admin/Users";
import { Jobs } from "./admin/Jobs";
import { GovernmentAdmin } from "./admin/GovernmentAdmin";
import { Usage } from "./admin/Usage";
import { Review } from "./admin/Review";
import { Crawler } from "./admin/Crawler";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="review" element={<Review />} />
            <Route path="crawler" element={<Crawler />} />
            <Route path="users" element={<Users />} />
            <Route path="jobs" element={<Jobs />} />
            <Route path="government" element={<GovernmentAdmin />} />
            <Route path="usage" element={<Usage />} />
          </Route>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/login" element={<Login />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/paused" element={<Paused />} />
            <Route path="/about" element={<About />} />
            <Route path="/events" element={<Events />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="/tools" element={<ToolsHome />} />
            <Route path="/tools/cv" element={<CvTool />} />
            <Route path="/tools/letter" element={<LetterTool />} />
            <Route path="/tools/interview" element={<InterviewTool />} />
            <Route path="/tools/email" element={<EmailTool />} />
            <Route path="/onboarding" element={<RequireAuth><Onboarding /></RequireAuth>} />
            <Route path="/matching" element={<RequireAuth><Matching /></RequireAuth>} />
            <Route path="/results" element={<RequireAuth><Results /></RequireAuth>} />
            <Route path="/matches" element={<RequireAuth><Matches /></RequireAuth>} />
            <Route path="/explore" element={<RequireAuth><Explore /></RequireAuth>} />
            <Route path="/government" element={<RequireAuth><Government /></RequireAuth>} />
            <Route path="/government/:id" element={<RequireAuth><GovernmentVacancy /></RequireAuth>} />
            <Route path="/apply/:kind/:id" element={<RequireAuth><Apply /></RequireAuth>} />
            <Route path="/letter/:kind/:id" element={<RequireAuth><Letter /></RequireAuth>} />
            <Route path="/interview/:kind/:id" element={<RequireAuth><Interview /></RequireAuth>} />
            <Route path="/slip" element={<RequireAuth><Slip /></RequireAuth>} />
            <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
