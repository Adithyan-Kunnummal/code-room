import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AuthContextProvider } from './context/AuthContext'
import { ToastProvider } from './components/Toast'

import Home from './components/Home'
import Editor from './components/editor/Editor'

// Keyed by room id so switching rooms remounts the editor with fresh state.
function RoomRoute() {
  const { roomId = '' } = useParams()
  return <Editor key={roomId} roomId={roomId} />
}

function App() {
  return (
    <AuthContextProvider>
      <ToastProvider>
        <Routes>
          <Route path='/' element={<Home />} />
          <Route path='/room/:roomId' element={<RoomRoute />} />
          <Route path='*' element={<Navigate to='/' replace />} />
        </Routes>
      </ToastProvider>
    </AuthContextProvider>
  )
}

export default App
