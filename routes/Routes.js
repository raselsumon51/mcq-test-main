const express = require('express');
const app = express();
const router = express.Router();
const asyncHandler = require('../utils/asyncHandler');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));


app.set('view engine', 'ejs');
const {getAnswers, getLeaderboard,getAllSubjects, getPracticeQuestions, getSingleSubject,uniqueSubjects, postExcelFormController,getExcelFormController, deleteExamController,subjectWiseMarksController, allMarksController, submitOnequestionController, addOnequestionController,correctAnswerController,resultController,startAnExamController, submitAnsController,getQuestionController, homeController, submitHomeForm , loginController, submitloginForm, dashboardController,logoutController, addQuestionController, addExamController,getExamsController, questionsController,questionSubmitController, getEditExamController, postEditExamController, getManageQuestionsController, getEditQuestionController, postEditQuestionController, deleteQuestionController, examSetupController} = require('../controllers/Controller');


const isAuthenticated = (req, res, next) => {
   if (req.session && req.session.userId && (req.session.role=="user" || req.session.role=="admin")) {
      // console.log(req.session.role=="user")
     return next(); // User is authenticated, proceed to the next middleware/route
   } else {
     res.redirect('/login'); // Redirect to the login page if not logged in
   }
 };

 const ensureAdminLogin = (req, res, next) => {
   if (req.session && req.session.userId && req.session.role=="admin") {
     return next(); // User is authenticated, proceed to the next middleware/route
   } else {
     res.redirect('/login'); // Redirect to the login page if not logged in
   }
 };



router.route('/signup')
   .get(homeController)
   .post(asyncHandler(submitHomeForm))


router.route('/login')
   .get(loginController)
   .post(asyncHandler(submitloginForm))

router.route('/dashboard')
   .get(ensureAdminLogin, asyncHandler(dashboardController))

// all subjects route
router.get("/subjects", asyncHandler(getAllSubjects));


// leader board route
router.get("/leader-board", asyncHandler(getLeaderboard));

// Logout route
router.get("/logout", asyncHandler(logoutController));

router.get("/add-exam", ensureAdminLogin, addQuestionController);
router.post("/add-exam", ensureAdminLogin, asyncHandler(addExamController));

router.get("/exam/edit/:examId", ensureAdminLogin, asyncHandler(getEditExamController));
router.post("/exam/edit/:examId", ensureAdminLogin, asyncHandler(postEditExamController));

router.get("/exams", ensureAdminLogin, asyncHandler(getExamsController))

// Manage/edit/delete individual questions of a subject's exam
router.get("/exam/:examId/manage-questions", ensureAdminLogin, asyncHandler(getManageQuestionsController));
router.get("/exam/:examId/questions/:qIndex/edit", ensureAdminLogin, asyncHandler(getEditQuestionController));
router.post("/exam/:examId/questions/:qIndex/edit", ensureAdminLogin, asyncHandler(postEditQuestionController));
router.post("/exam/:examId/questions/:qIndex/delete", ensureAdminLogin, asyncHandler(deleteQuestionController));

router.get("/exam/:examId/:numOfQuestions", ensureAdminLogin, asyncHandler(questionsController));
router.get("/exam/:examId", ensureAdminLogin, asyncHandler(addOnequestionController));
router.post("/exam/:examId", ensureAdminLogin, asyncHandler(submitOnequestionController));
// submitOnequestionController
router.post("/question-submit", ensureAdminLogin, asyncHandler(questionSubmitController));
// /exam-1



// router.get("/exam-1",examOneController);
router.post("/submit-answers", asyncHandler(submitAnsController));
router.get("/result", asyncHandler(resultController));
router.get("/all-marks/:examId/:userId", isAuthenticated, asyncHandler(allMarksController));
router.get("/subject-wise-marks", isAuthenticated, asyncHandler(subjectWiseMarksController));
// /all-answer/${examId}/${userId}

//Exam List Page Route 
router.get("/start-an-exam", asyncHandler(startAnExamController));
router.get("/exam-setup/:examId/:mode", asyncHandler(examSetupController));
router.get("/exam-started/:examId", asyncHandler(getQuestionController));   // home/examQuestions
router.post("/exam/delete/:examId", ensureAdminLogin, asyncHandler(deleteExamController));


// add  exam/67b4f554e5c0caa3812a7a80/excel route
router.get("/excel/:examId/", ensureAdminLogin, asyncHandler(getExcelFormController));
//post
router.post("/excel/:examId/", ensureAdminLogin, asyncHandler(postExcelFormController));

router.get("/", asyncHandler(uniqueSubjects));
router.get("/subject/:subjectName", asyncHandler(getSingleSubject));
router.get("/practice-exam/:examId", asyncHandler(getPracticeQuestions));
// question-answers/:examId
router.get("/question-answers/:examId", asyncHandler(getAnswers));
router.get("/correct-answer/:examId", asyncHandler(correctAnswerController));

module.exports = router;
