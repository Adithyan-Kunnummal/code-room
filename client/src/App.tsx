import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AuthContextProvider } from './context/AuthContext'
import { ProfileProvider } from './context/ProfileContext'
import { ToastProvider } from './components/Toast'

import Home from './components/Home'
import Editor from './components/editor/Editor'
import InvitePage from './components/InvitePage'
import AdminPage from './components/AdminPage'

// Keyed by room so switching rooms remounts the editor with fresh state.
function RoomRoute() {
  const { roomId = '' } = useParams()
  return <Editor key={roomId} roomParam={roomId} />
}

function App() {
  return (
    <AuthContextProvider>
      <ProfileProvider>
        <ToastProvider>
          <Routes>
            <Route path='/' element={<Home />} />
            <Route path='/room/:roomId' element={<RoomRoute />} />
            <Route path='/invite/:token' element={<InvitePage />} />
            <Route path='/admin' element={<AdminPage />} />
            <Route path='*' element={<Navigate to='/' replace />} />
          </Routes>
        </ToastProvider>
      </ProfileProvider>
    </AuthContextProvider>
  )
}

export default App
