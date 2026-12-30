import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Footer } from '@/components/Footer.tsx';
import { Navbar } from '@/components/Navbar.tsx';
import { HomePage } from '@/pages/HomePage.tsx';
import { RunReplayPage } from '@/pages/RunReplayPage.tsx';
import { TracesPage } from '@/pages/TracesPage.tsx';

export function App() {
	return (
		<HashRouter>
			<div className="alice-backdrop flex min-h-screen flex-col text-foreground">
				<Navbar />
				<main className="flex-1">
					<Routes>
						<Route path="/" element={<HomePage />} />
						<Route path="/traces" element={<TracesPage />} />
						<Route path="/run/:slug" element={<RunReplayPage />} />
						<Route path="*" element={<Navigate to="/" replace />} />
					</Routes>
				</main>
				<Footer />
			</div>
		</HashRouter>
	);
}
